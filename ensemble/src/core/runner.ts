import type { Account, AccountUsage, Activity, Device, Distribution, Effort, Engine, Job, Message, PermissionLevel, RunEvent, Task, ToolCall } from './types'
import { pickAccount } from './accounts'
import { addSpend, applyRateLimit, emptyUsage } from './limits'
import {
  addOutput,
  appendMessage,
  createTask,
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
import { briefPrompt, checkinPrompt, continuePrompt, systemPrompt, taskPrompt, transcript } from './prompts'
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

export type NotifyKind = 'needs-you' | 'done' | 'brief' | 'checkin' | 'limit'

export interface RunnerDeps {
  engines: Partial<Record<Engine, EngineAdapter>>
  platform: Device['kind']
  secret(accountId: string): Promise<string | null>
  notify(kind: NotifyKind, title: string, body: string): void
  memory(): string
  outputDir?: string
  now?: () => number
  maxParallel?: number
}

export type WaitReason = 'limits' | 'accounts' | 'no-engine'
export type Plan = { engine: Engine; account: Account } | { relay: true } | { waitUntil: number | null; reason: WaitReason }

export interface PlanContext {
  accounts: Account[]
  usage: Record<string, AccountUsage>
  distribution: Distribution
  now: number
  hasSecret: (id: string) => boolean
  recentRuns: Record<string, number>
  engines: Engine[]
  cloudAccountId: string | null
  pcOnline: boolean
  platform: Device['kind']
}

const PC_FRESH_MS = 90_000
const RECENT_MS = 7 * 86_400_000
const OPEN = new Set<Job['state']>(['pending', 'running', 'waiting'])

export function planExecution(ctx: PlanContext): Plan {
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
      hasSecret: ctx.hasSecret,
      recentRuns: ctx.recentRuns,
    })
    if ('account' in pick) return { engine, account: pick.account }
    if (pick.waitUntil !== null && (waitUntil === null || pick.waitUntil < waitUntil)) waitUntil = pick.waitUntil
  }
  return { waitUntil, reason: !anyEngine ? 'no-engine' : waitUntil === null ? 'accounts' : 'limits' }
}

export function pcOnline(devices: Record<string, Device>, now: number): boolean {
  return Object.values(devices).some((d) => d.kind === 'desktop' && d.freeSubscription && now - d.seenAt < PC_FRESH_MS)
}

interface Running {
  run: EngineRun | null
  engine: Engine
  account: Account
  messageId: string | null
  text: string
  refs: string[]
  stopped: boolean
}

export class Runner {
  private running = new Map<string, Running>()
  private reattach = new Set<string>()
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
    const run = this.running.get(job.id)?.run
    if (run) run.steer(text)
    else patchJob(job.id, { notes: job.notes ? `${job.notes}\n\n${text}` : text })
  }

  startTask(taskId: string, prompt?: string): void {
    const task = store.get().tasks[taskId]
    if (!task) return
    const active = this.jobForTask(taskId)
    if (active && OPEN.has(active.state)) {
      if (!prompt) return
      if (!this.ownsJob(active)) {
        this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt })
        return
      }
      if (this.running.get(active.id)?.run) patchTask(taskId, { status: 'running' })
      return this.addNote(active, prompt)
    }
    patchTask(taskId, { status: 'queued', waitUntil: null })
    this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt: prompt ?? taskPrompt(task), sessionId: task.session?.sessionId })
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
    if (job) this.stopJob(job.id, 'failed')
    patchTask(taskId, { status: 'cancelled', finishedAt: this.now() })
  }

  respondApproval(messageId: string, allow: boolean): void {
    const message = store.get().messages[messageId]
    if (!message?.approval || !message.jobId) return
    const entry = this.running.get(message.jobId)
    entry?.run?.approve(message.approval.id, allow)
    patchMessage(messageId, { approval: { ...message.approval, state: allow ? 'allowed' : 'denied' } })
    const taskId = store.get().jobs[message.jobId]?.taskId
    if (entry && taskId) patchTask(taskId, { status: 'running' })
  }

  recover(): void {
    for (const job of Object.values(store.get().jobs)) {
      if (job.state !== 'running' || this.running.has(job.id)) continue
      if (!this.ownsJob(job)) continue
      if (job.engine === 'cloud' && job.sessionId) this.reattach.add(job.id)
      patchJob(job.id, { state: 'pending', waitUntil: null })
    }
    this.tick()
  }

  tick(): void {
    const now = this.now()
    for (const job of Object.values(store.get().jobs)) {
      const run = this.running.get(job.id)?.run
      if (run && job.notes) {
        run.steer(job.notes)
        patchJob(job.id, { notes: undefined })
      }
      if (!this.ownsJob(job) || this.running.has(job.id)) continue
      if (job.state === 'pending' || (job.state === 'waiting' && (job.waitUntil === null || job.waitUntil <= now))) void this.drive(job.id)
    }
    this.prune(now)
  }

  private ownsJob(job: Job): boolean {
    if (job.target === 'pc') return this.deps.platform === 'desktop'
    return job.origin === store.get().deviceId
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
    this.addNote(into, job.prompt)
    if (job.target === 'pc' && job.origin !== store.get().deviceId) finishRelay(job.id)
    else patchJob(job.id, { state: 'done' })
  }

  private enqueue(input: Pick<Job, 'kind' | 'threadId' | 'prompt'> & Partial<Pick<Job, 'taskId' | 'routineId' | 'sessionId' | 'createdAt'>>): Job {
    const now = this.now()
    const job: Job = { id: uid('j'), state: 'pending', waitUntil: null, attempts: 0, origin: store.get().deviceId, createdAt: now, updatedAt: now, ...input }
    upsertJob(job)
    void this.drive(job.id)
    return job
  }

  private context(): PlanContext {
    const s = store.get()
    const now = this.now()
    const recentRuns: Record<string, number> = {}
    for (const j of Object.values(s.jobs)) if (j.accountId && now - j.createdAt < RECENT_MS) recentRuns[j.accountId] = (recentRuns[j.accountId] ?? 0) + 1
    return {
      accounts: s.accounts,
      usage: s.usage,
      distribution: s.settings.distribution,
      now,
      hasSecret: (id) => s.secrets[id] === true,
      recentRuns,
      engines: (['local', 'cloud'] as Engine[]).filter((e) => {
        const adapter = this.deps.engines[e]
        return adapter !== undefined && adapter.available?.() !== false && (e === 'local' || s.cloud !== null)
      }),
      cloudAccountId: s.cloud?.accountId ?? null,
      pcOnline: pcOnline(s.devices, now),
      platform: this.deps.platform,
    }
  }

  private async drive(jobId: string): Promise<void> {
    const job = store.get().jobs[jobId]
    if (!job || this.running.has(jobId)) return
    const parallel = [...this.running.values()].filter((r) => !r.stopped).length
    if (parallel >= (this.deps.maxParallel ?? 3)) return
    if (job.kind === 'task' && store.get().settings.pauseAll) return
    const into = job.kind !== 'routine' && this.sibling(job)
    if (into) return this.merge(job, into)
    const plan = planExecution(this.context())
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
    if (reason === 'limits') this.deps.notify('limit', 'Pausiert', 'Alle Konten sind am Limit. Ensemble macht von selbst weiter.')
  }

  private async launch(job: Job, engine: Engine, account: Account): Promise<void> {
    const adapter = this.deps.engines[engine]!
    const s = store.get()
    const entry: Running = { run: null, engine, account, messageId: null, text: '', refs: [], stopped: false }
    this.running.set(job.id, entry)
    const resume = job.engine === engine ? job.sessionId : job.kind === 'chat' ? s.threads[job.threadId]?.sessions[engine]?.sessionId : undefined
    const attach = this.reattach.delete(job.id) && engine === 'cloud' && resume === job.sessionId
    const fresh = !resume
    const history = fresh && job.kind !== 'task' ? transcript(this.threadMessages(job.threadId).filter((m) => m.createdAt < job.createdAt)) : ''
    const base = job.attempts > 0 && resume ? continuePrompt() : history ? `${history}\n\n${job.prompt}` : job.prompt
    const prompt = job.notes ? `${base}\n\n${job.notes}` : base
    patchJob(job.id, { state: 'running', engine, accountId: account.id, waitUntil: null, attempts: job.attempts + 1, notes: undefined })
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
          system: systemPrompt({ settings: s.settings, memory: this.deps.memory(), now: this.now(), where: engine === 'local' ? 'pc' : 'cloud', outputDir: engine === 'local' ? this.deps.outputDir : undefined }),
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
    } catch (e) {
      this.onEvent(job.id, { type: 'error', message: e instanceof Error ? e.message : String(e), account: isAuthError(e) ? 'authentication_failed' : undefined })
    }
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
        device: store.get().deviceId,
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
        patchJob(jobId, { sessionId: e.sessionId })
        if (job.kind === 'chat') setThreadSession(job.threadId, entry.engine, { sessionId: e.sessionId, accountId: entry.account.id })
        if (job.taskId) patchTask(job.taskId, { session: { engine: entry.engine, sessionId: e.sessionId, accountId: entry.account.id } })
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
        appendMessage({ threadId: job.threadId, role: 'event', kind: 'approval', text: e.approval.summary, approval: e.approval, jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
        if (job.taskId) patchTask(job.taskId, { status: 'needs-you' })
        this.deps.notify('needs-you', 'Freigabe nötig', e.approval.summary)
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
        if (entry.account.kind === 'api') setUsage(entry.account.id, (u) => addSpend(u, e.usd, now), emptyUsage(now))
        break
      case 'rate-limit':
        setUsage(entry.account.id, (u) => applyRateLimit(u, e.info, now), emptyUsage(now))
        break
      case 'limit-hit':
        setUsage(entry.account.id, (u) => ({ ...u, blockedUntil: e.resetsAt ?? now + 15 * 60_000, checkedAt: now }), emptyUsage(now))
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
        setUsage(entry.account.id, (u) => ({ ...u, error: e.account!, checkedAt: now }), emptyUsage(now))
        this.requeue(jobId)
        break
    }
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
    patchJob(jobId, { state: 'pending' })
    void this.drive(jobId)
  }

  private release(jobId: string): Running | undefined {
    const entry = this.running.get(jobId)
    this.running.delete(jobId)
    setLive(jobId, null)
    if (entry) entry.stopped = true
    queueMicrotask(() => this.tick())
    return entry
  }

  private stopJob(jobId: string, state: Job['state']): void {
    const entry = this.release(jobId)
    entry?.run?.stop()
    patchJob(jobId, { state })
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
  }

  private finish(jobId: string, text: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    if (!job || !entry) return
    const now = this.now()
    patchJob(jobId, { state: 'done' })
    if (job.target === 'pc' && job.origin !== store.get().deviceId) finishRelay(jobId)
    if (job.kind === 'task' && job.taskId) {
      const task = store.get().tasks[job.taskId]
      if (task && task.status !== 'needs-you' && task.status !== 'cancelled') {
        patchTask(job.taskId, { status: 'done', summary: text, finishedAt: now })
        appendMessage({ threadId: job.threadId, role: 'assistant', kind: 'task-update', text: firstParagraph(text), taskRefs: [job.taskId], jobId })
        this.deps.notify('done', `Fertig: ${task.title}`, firstParagraph(text))
      }
      return
    }
    if (job.kind === 'routine') {
      this.finishRoutine(job, entry.refs, text)
      return
    }
    if (entry.messageId) patchMessage(entry.messageId, { text: text || entry.text, pending: false })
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
    this.deps.notify(kind ?? 'checkin', routine?.title ?? 'Ensemble', firstParagraph(reply.body))
  }

  private pauseForBudget(jobId: string): void {
    const job = store.get().jobs[jobId]
    const entry = this.release(jobId)
    if (!job) return
    patchJob(jobId, { state: 'done' })
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
    if (job.taskId) patchTask(job.taskId, { status: 'needs-you' })
    appendMessage({ threadId: job.threadId, role: 'event', kind: 'limit', text: 'budget', jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
    this.deps.notify('needs-you', 'Budget erreicht', 'Eine Aufgabe hat ihr Budget erreicht und wartet auf dich.')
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
      patchJob(jobId, { state: 'waiting', waitUntil: this.now() + 30_000, error: message })
      return
    }
    patchJob(jobId, { state: 'failed', error: message })
    if (job.target === 'pc' && job.origin !== store.get().deviceId) finishRelay(jobId)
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

export function firstParagraph(text: string, max = 280): string {
  const p = text.trim().split(/\n\s*\n/)[0]?.replace(/^#+\s*/, '') ?? ''
  return p.length > max ? `${p.slice(0, max - 1)}…` : p
}
