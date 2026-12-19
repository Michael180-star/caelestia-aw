import type { Account, AccountUsage, Activity, Device, Distribution, Effort, Engine, Job, JobState, Message, NotifyKind, PermissionLevel, RunEvent, Task, ToolCall } from './types'
import { HAND_OVER } from './activity'
import { pickAccount, usableHere } from './accounts'
import { addSpend, applyRateLimit, emptyUsage } from './limits'
import {
  addOutput,
  appendMessage,
  createTask,
  dropJob,
  finishRelay,
  patchJob,
  patchMessage,
  patchRoutine,
  patchTask,
  setLive,
  setThreadSession,
  setUsage,
  upsertJob,
} from './actions'
import { store } from './store'
import { uid } from './ids'
import { briefPrompt, checkinPrompt, continuePrompt, systemPrompt, taskPrompt, transcript, type PcDirs } from './prompts'
import { parseReply } from './brief'
import { handleTool } from './tools'
import { isAuthError } from './cloud/client'

export interface EngineStart {
  jobId: string
  account: Account
  secret: string | null
  prompt: string
  resume?: string
  attach?: boolean
  checkpoint?: string
  budgetUsd: number
  system: string
  model: string
  effort: Effort
  permission: PermissionLevel
  threadId: string
  taskId?: string
}

export interface EngineRun {
  steer(text: string): void
  stop(): void
  approve(approvalId: string, allow: boolean): void
}

export interface EngineAdapter {
  available?(): boolean
  start(req: EngineStart, emit: (e: RunEvent) => void, onTool: (call: ToolCall) => Promise<string>): Promise<EngineRun>
}

export class SessionGone extends Error {
  constructor() {
    super('session gone')
  }
}

export type RunnerText = 'paused' | 'pausedBody' | 'approval' | 'handOver' | 'action' | 'taskDone' | 'budget' | 'budgetBody' | 'needsYou'

export interface RunnerDeps {
  engines: Partial<Record<Engine, EngineAdapter>>
  platform: Device['kind']
  secret(accountId: string): Promise<string | null>
  notify(kind: NotifyKind, title: string, body: string, tag?: string): void
  text(key: RunnerText, vars?: Record<string, string>): string
  memory(): string
  claim?(key: string, at: number): Promise<boolean>
  dirs?: PcDirs
  now?: () => number
  maxParallel?: number
}

type WaitReason = 'limits' | 'accounts' | 'no-engine'
export type Plan = { engine: Engine; account: Account } | { relay: true } | { waitUntil: number | null; reason: WaitReason }

interface PlanContext {
  accounts: Account[]
  usage: Record<string, AccountUsage>
  distribution: Distribution
  now: number
  usable: (a: Account) => boolean
  recentRuns: Record<string, number>
  engines: Engine[]
  cloudAccountId: string | null
  pcOnline: boolean
  platform: Device['kind']
}

const PC_FRESH_MS = 90_000
const RELAY_PATIENCE_MS = 2 * 60_000
const RECENT_MS = 7 * 86_400_000
const OPEN = new Set<JobState>(['pending', 'running', 'waiting'])

function planExecution(ctx: PlanContext): Plan {
  if (ctx.platform !== 'desktop' && ctx.pcOnline) return { relay: true }
  const live = ctx.accounts.filter((a) => !a.deletedAt)
  let waitUntil: number | null = null
  let anyEngine = false
  for (const engine of ctx.engines) {
    const accounts = engine === 'cloud' ? live.filter((a) => a.id === ctx.cloudAccountId) : live
    if (engine === 'cloud' && !accounts.length) continue
    anyEngine = true
    const pick = pickAccount(accounts, ctx.usage, {
      engine,
      now: ctx.now,
      distribution: ctx.distribution,
      usable: ctx.usable,
      recentRuns: ctx.recentRuns,
    })
    if ('account' in pick) return { engine, account: pick.account }
    if (pick.waitUntil !== null && (waitUntil === null || pick.waitUntil < waitUntil)) waitUntil = pick.waitUntil
  }
  return { waitUntil, reason: !anyEngine ? 'no-engine' : waitUntil === null ? 'accounts' : 'limits' }
}

function pcOnline(devices: Record<string, Device>, now: number): boolean {
  return Object.values(devices).some((d) => d.kind === 'desktop' && d.freeSubscription && now - d.seenAt < PC_FRESH_MS)
}

function unsent(notes: string | undefined, sent: string | undefined): string | undefined {
  if (!notes || !sent || !notes.startsWith(sent)) return notes
  return notes.slice(sent.length).trim() || undefined
}

interface Running {
  run: EngineRun | null
  engine: Engine
  account: Account
  attempts: number
  resumed?: string
  sent?: string
  steered: string[]
  session: string | null
  messageId: string | null
  text: string
  refs: string[]
  answered: Set<string>
  stopped: boolean
}

export class Runner {
  private running = new Map<string, Running>()
  private reattach = new Set<string>()
  private claiming = new Set<string>()
  private yielded = new Set<string>()
  private readonly now: () => number

  constructor(private deps: RunnerDeps) {
    this.now = deps.now ?? Date.now
  }

  isRunning(jobId: string): boolean {
    return this.running.has(jobId)
  }

  send(threadId: string, text: string): void {
    const now = this.now()
    appendMessage({ threadId, role: 'user', text, createdAt: now })
    const active = Object.values(store.get().jobs).find((j) => j.threadId === threadId && j.kind === 'chat' && OPEN.has(j.state) && this.ownsJob(j))
    if (active) return this.addNote(active, text)
    this.enqueue({ kind: 'chat', threadId, prompt: text, createdAt: now })
  }

  private addNote(job: Job, text: string): void {
    const entry = this.running.get(job.id)
    if (entry?.run) {
      entry.steered.push(text)
      return entry.run.steer(text)
    }
    const notes = store.get().jobs[job.id]?.notes
    patchJob(job.id, { notes: notes ? `${notes}\n\n${text}` : text })
  }

  startTask(taskId: string, prompt?: string): void {
    const task = store.get().tasks[taskId]
    if (!task || task.deletedAt) return
    const active = this.jobForTask(taskId)
    if (active && OPEN.has(active.state)) {
      if (!prompt) return
      if (!this.ownsJob(active)) return void this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt })
      if (this.running.get(active.id)?.run) patchTask(taskId, { status: 'running' })
      return this.addNote(active, prompt)
    }
    patchTask(taskId, { status: 'queued', waitUntil: null, startedAt: this.now() })
    this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt: prompt ?? '' })
  }

  runRoutine(routineId: string): void {
    const routine = store.get().routines[routineId]
    if (!routine) return
    patchRoutine(routineId, { lastRunAt: this.now() })
    const name = store.get().settings.name
    const prompt = routine.builtin === 'brief' ? briefPrompt(name) : routine.builtin === 'checkin' ? checkinPrompt() : routine.prompt
    this.enqueue({ kind: 'routine', threadId: routine.threadId, routineId, prompt })
  }

  cancel(taskId: string): void {
    const job = this.jobForTask(taskId)
    if (job && OPEN.has(job.state) && this.ownsJob(job)) this.stopJob(job.id)
    patchTask(taskId, { status: 'cancelled', finishedAt: this.now(), cancelledAt: this.now() })
  }

  respondApproval(messageId: string, allow: boolean): void {
    const message = store.get().messages[messageId]
    if (!message?.approval || !message.jobId) return
    const entry = this.running.get(message.jobId)
    entry?.answered.add(message.approval.id)
    entry?.run?.approve(message.approval.id, allow)
    patchMessage(messageId, { approval: { ...message.approval, state: allow ? 'allowed' : 'denied' } })
    const taskId = store.get().jobs[message.jobId]?.taskId
    if (entry && taskId) patchTask(taskId, { status: 'running' })
  }

  recover(): void {
    for (const job of Object.values(store.get().jobs)) {
      if (job.state !== 'running' || this.running.has(job.id) || !this.ownsJob(job)) continue
      if (job.engine === 'cloud' && job.sessionId) this.reattach.add(job.id)
      patchJob(job.id, { state: 'pending', waitUntil: null })
    }
    this.tick()
  }

  tick(): void {
    const now = this.now()
    for (const job of Object.values(store.get().jobs)) {
      if (this.stranded(job, now)) void this.takeBack(job)
      if (!this.ownsJob(job)) continue
      if (this.running.has(job.id)) {
        if (this.abandoned(job)) this.stopJob(job.id)
        else this.forward(job.id)
        continue
      }
      if (job.state === 'pending' || (job.state === 'waiting' && (job.waitUntil === null || job.waitUntil <= now))) void this.drive(job.id)
    }
    this.prune(now)
  }

  private forward(jobId: string): void {
    const entry = this.running.get(jobId)
    if (!entry?.run) return
    for (const m of Object.values(store.get().messages)) {
      if (m.jobId !== jobId || !m.approval || m.approval.state === 'pending' || entry.answered.has(m.approval.id)) continue
      entry.answered.add(m.approval.id)
      entry.run.approve(m.approval.id, m.approval.state === 'allowed')
    }
    this.flushNotes(jobId)
  }

  private flushNotes(jobId: string): void {
    const entry = this.running.get(jobId)
    const notes = store.get().jobs[jobId]?.notes
    if (!entry?.run || !entry.session || !notes) return
    entry.steered.push(notes)
    entry.run.steer(notes)
    patchJob(jobId, { notes: undefined })
  }

  private stranded(job: Job, now: number): boolean {
    const s = store.get()
    if (!this.deps.claim || this.deps.platform === 'desktop' || this.yielded.has(job.id)) return false
    return job.target === 'pc' && job.origin === s.deviceId && job.state === 'pending' && now - job.updatedAt > RELAY_PATIENCE_MS && !pcOnline(s.devices, now)
  }

  private async takeBack(job: Job): Promise<void> {
    const mine = await this.claim(job)
    if (mine === false) this.yielded.add(job.id)
    if (!mine) return
    patchJob(job.id, { target: undefined, holder: store.get().deviceId })
    void this.drive(job.id)
  }

  private async claimRelay(job: Job): Promise<void> {
    const mine = await this.claim(job)
    if (mine === false) return dropJob(job.id)
    if (!mine) return
    patchJob(job.id, { holder: store.get().deviceId })
    void this.drive(job.id)
  }

  private async claim(job: Job): Promise<boolean | null> {
    if (!this.deps.claim || this.claiming.has(job.id)) return null
    this.claiming.add(job.id)
    try {
      return await this.deps.claim(`job-${job.id}`, job.createdAt)
    } catch {
      return null
    } finally {
      this.claiming.delete(job.id)
    }
  }

  private ownsJob(job: Job): boolean {
    if (job.target === 'pc') return this.deps.platform === 'desktop'
    return job.origin === store.get().deviceId
  }

  private abandoned(job: Job): boolean {
    if (job.kind !== 'task') return false
    const task = job.taskId ? store.get().tasks[job.taskId] : undefined
    return !task || !!task.deletedAt || task.status === 'cancelled'
  }

  private jobForTask(taskId: string): Job | undefined {
    return Object.values(store.get().jobs)
      .filter((j) => j.taskId === taskId)
      .sort((a, b) => Number(OPEN.has(b.state)) - Number(OPEN.has(a.state)) || b.createdAt - a.createdAt)[0]
  }

  private sibling(job: Job): Job | undefined {
    const same = (j: Job) => (job.taskId ? j.taskId === job.taskId : j.kind === 'chat' && job.kind === 'chat' && j.threadId === job.threadId)
    return Object.values(store.get().jobs).find((j) => j.id !== job.id && j.createdAt <= job.createdAt && OPEN.has(j.state) && this.ownsJob(j) && same(j))
  }

  private merge(job: Job, into: Job): void {
    if (job.prompt) this.addNote(into, job.prompt)
    this.settle(job, 'done')
  }

  private settle(job: Job, state: 'done' | 'failed', error?: string): void {
    if (job.target === 'pc' && job.origin !== store.get().deviceId) finishRelay(job.id)
    else patchJob(job.id, { state, error })
  }

  private enqueue(input: Pick<Job, 'kind' | 'threadId' | 'prompt'> & Partial<Pick<Job, 'taskId' | 'routineId' | 'createdAt'>>): Job {
    const now = this.now()
    const job: Job = { id: uid('j'), state: 'pending', waitUntil: null, attempts: 0, origin: store.get().deviceId, createdAt: now, updatedAt: now, ...input }
    upsertJob(job)
    void this.drive(job.id)
    return job
  }

  private context(only?: Engine, relay = true): PlanContext {
    const s = store.get()
    const now = this.now()
    const recentRuns: Record<string, number> = {}
    for (const j of Object.values(s.jobs)) if (j.accountId && now - j.createdAt < RECENT_MS) recentRuns[j.accountId] = (recentRuns[j.accountId] ?? 0) + 1
    return {
      accounts: s.accounts,
      usage: s.usage,
      distribution: s.settings.distribution,
      now,
      usable: (a) => usableHere(a, s.secrets, s.deviceId),
      recentRuns,
      engines: (['local', 'cloud'] as Engine[]).filter((e) => {
        const adapter = this.deps.engines[e]
        return (!only || e === only) && adapter !== undefined && adapter.available?.() !== false && (e === 'local' || s.cloud !== null)
      }),
      cloudAccountId: s.cloud?.accountId ?? null,
      pcOnline: relay && !only && pcOnline(s.devices, now),
      platform: this.deps.platform,
    }
  }

  private async drive(jobId: string): Promise<void> {
    const job = store.get().jobs[jobId]
    if (!job || !OPEN.has(job.state) || this.running.has(jobId)) return
    const me = store.get().deviceId
    if (this.deps.claim && job.target === 'pc' && job.origin !== me && job.holder !== me) return this.claimRelay(job)
    if (this.abandoned(job)) return this.settle(job, 'done')
    if (this.running.size >= (this.deps.maxParallel ?? 3)) return
    if (job.kind === 'task' && store.get().settings.pauseAll) return
    const into = job.kind !== 'routine' && this.sibling(job)
    if (into) return this.merge(job, into)
    const plan = planExecution(this.context(this.reattach.has(jobId) ? 'cloud' : undefined, !job.holder))
    if ('relay' in plan) {
      patchJob(jobId, { target: 'pc', state: 'pending' })
      return
    }
    if ('waitUntil' in plan) {
      this.wait(job, plan.waitUntil, plan.reason)
      return
    }
    await this.launch(job, plan.engine, plan.account)
  }

  private wait(job: Job, waitUntil: number | null, reason: WaitReason): void {
    const first = job.state !== 'waiting'
    patchJob(job.id, { state: 'waiting', waitUntil: waitUntil ?? this.now() + 5 * 60_000 })
    if (job.taskId) patchTask(job.taskId, { status: 'waiting', waitUntil })
    if (!first) return
    appendMessage({
      threadId: job.threadId,
      role: 'event',
      kind: 'limit',
      text: reason,
      jobId: job.id,
      taskRefs: job.taskId ? [job.taskId] : undefined,
      createdAt: this.now(),
    })
    if (reason === 'limits') this.deps.notify('limit', this.deps.text('paused'), this.deps.text('pausedBody'))
  }

  private conversation(job: Job, engine: Engine): { resume?: string; prompt: string } {
    const notes = job.notes ? `\n\n${job.notes}` : ''
    if (job.engine === engine && job.sessionId) return { resume: job.sessionId, prompt: continuePrompt() + notes }
    const s = store.get()
    if (job.kind === 'chat') {
      const session = s.threads[job.threadId]?.sessions[engine]
      const missed = this.threadMessages(job.threadId).filter((m) => m.createdAt < job.createdAt && (!session || m.createdAt > session.seenAt))
      const context = transcript(missed, !!session)
      return { resume: session?.sessionId, prompt: (context ? `${context}\n\n${job.prompt}` : job.prompt) + notes }
    }
    const task = job.taskId ? s.tasks[job.taskId] : undefined
    if (task?.session?.engine === engine) return { resume: task.session.sessionId, prompt: (job.prompt || continuePrompt()) + notes }
    return { prompt: (task ? taskPrompt(task, job.prompt) : job.prompt) + notes }
  }

  private bubble(job: Job): Message | undefined {
    if (job.kind !== 'chat') return undefined
    return Object.values(store.get().messages).find((m) => m.jobId === job.id && m.role === 'assistant' && m.pending)
  }

  private async launch(job: Job, engine: Engine, account: Account): Promise<void> {
    const adapter = this.deps.engines[engine]!
    const s = store.get()
    const { resume, prompt } = this.conversation(job, engine)
    const own = resume !== undefined && resume === job.sessionId
    const bubble = this.bubble(job)
    const entry: Running = {
      run: null,
      engine,
      account,
      attempts: job.attempts,
      resumed: resume,
      sent: job.notes,
      steered: [],
      session: null,
      messageId: bubble?.id ?? null,
      text: bubble?.text ?? '',
      refs: [],
      answered: new Set(),
      stopped: false,
    }
    this.running.set(job.id, entry)
    const attach = this.reattach.delete(job.id) && own
    patchJob(job.id, { state: 'running', engine, accountId: account.id, waitUntil: null, attempts: job.attempts + 1, ...(own ? {} : { sessionId: undefined, checkpoint: undefined }) })
    if (job.taskId) patchTask(job.taskId, { status: 'running', waitUntil: null })
    try {
      const secret = await this.deps.secret(account.id)
      entry.run = await adapter.start(
        {
          jobId: job.id,
          account,
          secret,
          prompt,
          resume,
          attach,
          checkpoint: own ? job.checkpoint : undefined,
          budgetUsd: job.kind === 'routine' ? s.settings.routineBudgetUsd : s.settings.taskBudgetUsd,
          system: systemPrompt({ settings: s.settings, memory: this.deps.memory(), now: this.now(), where: engine === 'local' ? 'pc' : 'cloud', dirs: engine === 'local' ? this.deps.dirs : undefined }),
          model: s.settings.model,
          effort: s.settings.effort,
          permission: s.settings.permission,
          threadId: job.threadId,
          taskId: job.taskId,
        },
        (e) => this.onEvent(job.id, e),
        (call) => this.onTool(job.id, call),
      )
      if (entry.stopped) entry.run.stop()
      else this.forward(job.id)
    } catch (e) {
      if (this.running.get(job.id) !== entry) return
      if (e instanceof SessionGone && resume) {
        this.forget(job, engine, resume)
        return this.requeue(job.id)
      }
      this.onEvent(job.id, { type: 'error', message: e instanceof Error ? e.message : String(e), account: isAuthError(e) ? 'authentication_failed' : undefined })
    }
  }

  private forget(job: Job, engine: Engine, sessionId: string): void {
    if (job.sessionId === sessionId) patchJob(job.id, { sessionId: undefined, checkpoint: undefined })
    if (store.get().threads[job.threadId]?.sessions[engine]?.sessionId === sessionId) setThreadSession(job.threadId, engine, null)
    const task = job.taskId ? store.get().tasks[job.taskId] : undefined
    if (task?.session?.sessionId === sessionId) patchTask(task.id, { session: undefined })
  }

  private threadMessages(threadId: string): Message[] {
    return Object.values(store.get().messages)
      .filter((m) => m.threadId === threadId && !m.deletedAt)
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  private onTool(jobId: string, call: ToolCall): Promise<string> {
    const job = store.get().jobs[jobId]
    return handleTool(
      { ...call, threadId: job?.threadId ?? call.threadId, taskId: job?.taskId },
      {
        startTask: (id) => this.startTask(id),
        notify: (title, body) => this.deps.notify('needs-you', title, body),
        asked: (question) => this.deps.notify('needs-you', this.deps.text('needsYou'), question),
        device: store.get().deviceId,
        origin: job?.origin ?? store.get().deviceId,
        onTaskCreated: (id) => this.attachTaskRef(jobId, id),
      },
    )
  }

  private attachTaskRef(jobId: string, taskId: string): void {
    const entry = this.running.get(jobId)
    entry?.refs.push(taskId)
    const messageId = this.ensureMessage(jobId)
    if (messageId) patchMessage(messageId, (m) => ({ taskRefs: [...(m.taskRefs ?? []), taskId] }))
  }

  private ensureMessage(jobId: string): string | null {
    const entry = this.running.get(jobId)
    const job = store.get().jobs[jobId]
    if (!entry || !job || job.kind !== 'chat') return null
    if (entry.messageId) return entry.messageId
    entry.messageId = appendMessage({ threadId: job.threadId, role: 'assistant', text: '', pending: true, jobId, accountId: entry.account.id }).id
    return entry.messageId
  }

  private onEvent(jobId: string, e: RunEvent): void {
    const entry = this.running.get(jobId)
    const job = store.get().jobs[jobId]
    if (!entry || !job) return
    const now = this.now()
    switch (e.type) {
      case 'session':
        this.bindSession(job, entry, e.sessionId)
        break
      case 'checkpoint':
        patchJob(jobId, { checkpoint: e.checkpoint })
        break
      case 'text':
        if (e.delta) {
          setLive(jobId, { text: (store.get().live[jobId]?.text ?? '') + e.text })
          break
        }
        entry.text = entry.text ? `${entry.text}\n\n${e.text}` : e.text
        setLive(jobId, { text: '' })
        if (job.kind === 'chat') patchMessage(this.ensureMessage(jobId)!, { text: entry.text })
        break
      case 'activity':
        this.recordActivity(jobId, job, e.activity)
        break
      case 'approval': {
        const { approval } = e
        const action = this.deps.text('action', { label: approval.label })
        appendMessage({ threadId: job.threadId, role: 'event', kind: 'approval', text: approval.target, approval, jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
        if (job.taskId) patchTask(job.taskId, { status: 'needs-you' })
        if (approval.tool === HAND_OVER) this.deps.notify('needs-you', this.deps.text('handOver'), approval.target)
        else this.deps.notify('needs-you', this.deps.text('approval'), approval.target ? `${action}: ${approval.target}` : action)
        break
      }
      case 'output':
        addOutput({ ...e.output, taskId: job.taskId })
        break
      case 'budget':
        this.pauseForBudget(jobId)
        break
      case 'cost':
        if (job.taskId) patchTask(job.taskId, (t) => ({ costUsd: t.costUsd + e.usd }))
        if (entry.account.kind === 'api') setUsage(entry.account.id, (u) => addSpend(u, e.usd, now, store.get().deviceId), emptyUsage())
        break
      case 'rate-limit':
        setUsage(entry.account.id, (u) => applyRateLimit(u, e.info, now), emptyUsage())
        break
      case 'limit-hit':
        setUsage(entry.account.id, (u) => ({ ...u, blockedUntil: e.resetsAt ?? now + 15 * 60_000, checkedAt: now }), emptyUsage())
        this.requeue(jobId)
        break
      case 'done':
        this.finish(jobId, job.kind === 'task' ? e.text || entry.text : entry.text || e.text)
        break
      case 'error':
        if (!e.account) {
          this.fail(jobId, e.message)
          break
        }
        setUsage(entry.account.id, (u) => ({ ...u, error: e.account!, checkedAt: now }), emptyUsage())
        this.requeue(jobId)
        break
    }
  }

  private bindSession(job: Job, entry: Running, sessionId: string): void {
    entry.session = sessionId
    patchJob(job.id, { sessionId, notes: unsent(store.get().jobs[job.id]?.notes, entry.sent) })
    if (job.kind === 'chat') {
      const prev = store.get().threads[job.threadId]?.sessions[entry.engine]
      const seenAt = prev && prev.sessionId === entry.resumed ? prev.seenAt : job.createdAt
      if (prev?.sessionId !== sessionId || prev.accountId !== entry.account.id || prev.seenAt !== seenAt) {
        setThreadSession(job.threadId, entry.engine, { sessionId, accountId: entry.account.id, seenAt })
      }
    }
    if (job.taskId) patchTask(job.taskId, { session: { engine: entry.engine, sessionId, accountId: entry.account.id } })
    this.forward(job.id)
  }

  private recordActivity(jobId: string, job: Job, activity: Activity): void {
    const upsert = (list: Activity[] = []) => {
      const i = list.findIndex((a) => a.id === activity.id)
      if (i === -1) return [...list, activity]
      return list.map((a, k) => (k === i ? { ...a, status: activity.status, ...(activity.label ? { label: activity.label, detail: activity.detail } : {}) } : a))
    }
    setLive(jobId, { activity: activity.status === 'running' ? activity.label : null })
    if (job.taskId) patchTask(job.taskId, (t) => ({ steps: upsert(t.steps).slice(-200) }))
    else {
      const id = this.ensureMessage(jobId)
      if (id) patchMessage(id, (m) => ({ activity: upsert(m.activity).slice(-60) }))
    }
  }

  private requeue(jobId: string): void {
    const entry = this.running.get(jobId)
    if (!entry) return
    entry.stopped = true
    entry.run?.stop()
    this.running.delete(jobId)
    setLive(jobId, null)
    patchJob(jobId, { state: 'pending', attempts: entry.attempts, notes: this.undelivered(jobId, entry) })
    void this.drive(jobId)
  }

  private undelivered(jobId: string, entry: Running | undefined): string | undefined {
    const notes = store.get().jobs[jobId]?.notes
    return [...(entry?.steered ?? []), notes].filter(Boolean).join('\n\n') || undefined
  }

  private release(jobId: string): Running | undefined {
    const entry = this.running.get(jobId)
    const job = store.get().jobs[jobId]
    this.running.delete(jobId)
    setLive(jobId, null)
    if (entry) entry.stopped = true
    if (entry?.session && job?.kind === 'chat') {
      const session = store.get().threads[job.threadId]?.sessions[entry.engine]
      if (session?.sessionId === entry.session) setThreadSession(job.threadId, entry.engine, { ...session, seenAt: this.now() })
    }
    queueMicrotask(() => this.tick())
    return entry
  }

  private stopJob(jobId: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    entry?.run?.stop()
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
    if (job) this.settle(job, 'done')
  }

  private finish(jobId: string, text: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    if (!job || !entry) return
    const now = this.now()
    this.settle(job, 'done')
    if (job.kind === 'task' && job.taskId) {
      const task = store.get().tasks[job.taskId]
      if (task && task.status !== 'needs-you' && task.status !== 'cancelled' && !task.deletedAt) {
        patchTask(job.taskId, { status: 'done', summary: text, finishedAt: now })
        appendMessage({ threadId: job.threadId, role: 'assistant', kind: 'task-update', text: firstParagraph(text), taskRefs: [job.taskId], jobId })
        this.deps.notify('done', this.deps.text('taskDone', { title: task.title }), firstParagraph(text))
      }
      return
    }
    if (job.kind === 'routine') return this.finishRoutine(job, entry.refs, text)
    if (entry.messageId) patchMessage(entry.messageId, { text: text || entry.text, pending: false })
    else if (text) appendMessage({ threadId: job.threadId, role: 'assistant', text, jobId, accountId: entry.account.id })
  }

  private finishRoutine(job: Job, created: string[], text: string): void {
    this.deliverRoutine({ routineId: job.routineId, threadId: job.threadId, seed: job.id, jobId: job.id }, text, created)
  }

  deliverRoutine(run: { routineId?: string; threadId: string; seed: string; jobId?: string }, text: string, created: string[] = []): void {
    const reply = parseReply(text)
    if (reply.quiet || (!reply.body && !reply.tasks.length && !created.length)) return
    const routine = run.routineId ? store.get().routines[run.routineId] : undefined
    const refs = [...created, ...this.createBriefTasks(reply.tasks, run.threadId, run.seed, routine?.id)]
    const kind = routine?.builtin === 'brief' ? 'brief' : routine?.builtin === 'checkin' ? 'checkin' : undefined
    appendMessage({ id: `msg-${run.seed}`, threadId: run.threadId, role: 'assistant', text: reply.body, taskRefs: refs, kind, jobId: run.jobId })
    this.deps.notify(kind ?? 'checkin', routine?.title ?? 'Ensemble', firstParagraph(reply.body), run.seed)
  }

  private pauseForBudget(jobId: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    if (!job) return
    this.settle(job, 'done')
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
    if (job.taskId) patchTask(job.taskId, { status: 'needs-you' })
    appendMessage({ threadId: job.threadId, role: 'event', kind: 'limit', text: 'budget', jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
    this.deps.notify('needs-you', this.deps.text('budget'), this.deps.text('budgetBody'))
  }

  private createBriefTasks(items: ReturnType<typeof parseReply>['tasks'], threadId: string, seed: string, routineId?: string): string[] {
    const refs: string[] = []
    items.forEach((item, i) => {
      const id = `${seed}-${i}`
      if (!store.get().tasks[id]) {
        const status: Task['status'] = item.status === 'running' ? 'queued' : item.status
        createTask({ id, title: item.title, goal: item.goal, status, threadId, routineId })
        if (item.status === 'running') this.startTask(id)
      }
      refs.push(id)
    })
    return refs
  }

  private fail(jobId: string, message: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    if (!job) return
    if (job.attempts < 2) {
      patchJob(jobId, { state: 'waiting', waitUntil: this.now() + 30_000, error: message, notes: this.undelivered(jobId, entry) })
      return
    }
    this.settle(job, 'failed', message)
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
    if (job.taskId) patchTask(job.taskId, { status: 'failed', summary: message, finishedAt: this.now() })
    appendMessage({ threadId: job.threadId, role: 'event', kind: 'error', text: message, jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
  }

  private prune(now: number): void {
    const jobs = store.get().jobs
    const stale = Object.values(jobs).filter((j) => (j.state === 'done' || j.state === 'failed') && now - j.updatedAt > RECENT_MS)
    if (!stale.length) return
    store.set((s) => {
      const next = { ...s.jobs }
      for (const j of stale) delete next[j.id]
      return { jobs: next }
    })
  }
}

function firstParagraph(text: string, max = 280): string {
  const p = text.trim().split(/\n\s*\n/)[0]?.replace(/^#+\s*/, '') ?? ''
  return p.length > max ? `${p.slice(0, max - 1)}…` : p
}
