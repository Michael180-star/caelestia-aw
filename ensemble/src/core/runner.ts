import type { Account, AccountUsage, Activity, Attachment, Device, Distribution, Effort, Engine, Job, JobState, Message, NotifyKind, PermissionLevel, RunEvent, Task, ToolCall, WorkWhere } from './types'
import type { CloudJob, Gear, RunInfo, RunResult, RunStep, RunTool } from './cloud/protocol'
import type { HandBack } from './cloud/hub'
import { fileKind } from './cloud/protocol'
import { gearFor, richest } from './cloud/gear'
import { isGpt, UNREADABLE } from './cloud/chatgpt'
import { HAND_OVER } from './activity'
import { cloudReady, executorFor, pcOnline, pickAccount, sooner, usableFor, usableHere, type Wait } from './accounts'
import { accepted, addSpend, applyRateLimit, applyUsageSnapshot, emptyUsage, refused } from './limits'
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
  upsertAccount,
  upsertJob,
} from './actions'
import { store } from './store'
import { markOf, uid } from './ids'
import { filesIn, withFiles } from './attachments'
import { currentModel } from './defaults'
import { continuePrompt, handOverPrompt, passed, systemPrompt, taskPrompt, transcript, verifyPrompt, voicePrompt, type PcDirs } from './prompts'
import { firstParagraph, parseReply } from './brief'
import { handleTool, refusals } from './tools'
import { roundPrompt, WEEK_DAYS } from './rounds'
import { needsStanding, standing } from './standing'
import { learnLines } from './learn/text'
import { isWarm, keepSession, type SessionMark } from './session'
import { spentCloud, spentLocal } from './spend'

export interface EngineStart {
  jobId: string
  kind: Job['kind']
  title: string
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
  routineId?: string
  origin: string
  createdAt: number
  executor?: Account | null
  gear: Gear
  state?: string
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

export class Requeue extends Error {}

export type RunnerText = 'paused' | 'pausedBody' | 'approval' | 'handOver' | 'action' | 'taskDone' | 'budget' | 'budgetBody' | 'needsYou' | 'checking' | 'checked' | 'cloudLost' | 'cloudLostChat' | 'cloudNeeds' | 'cloudNeedsSoon' | 'gptWorking' | 'gptSilent' | 'gptHelper' | 'gptLost' | 'gptLostChat' | 'gptUnread' | 'gptRefused'

export interface CloudView {
  warm(accountId: string, need: Gear): boolean
  known(run: string): boolean
  readonly collected: boolean
}

export interface RunnerDeps {
  engines: Partial<Record<Engine, EngineAdapter>>
  platform: Device['kind']
  secret(accountId: string): Promise<string | null>
  notify(kind: NotifyKind, title: string, body: string, tag?: string): void
  text(key: RunnerText, vars?: Record<string, string>): string
  memory(): string
  place?(text: string, engine: Engine): Promise<string>
  material?(input: Record<string, unknown>): Promise<string>
  recheck?(accountId: string): Promise<void>
  claim?(key: string, at: number): Promise<boolean>
  cloud?: CloudView
  dirs?: PcDirs
  now?: () => number
  maxParallel?: number
}

type WaitReason = 'limits' | 'accounts' | 'no-engine' | 'retry'
export type Plan = { engine: Engine; account: Account } | { relay: true } | { waitUntil: number | null; reason: WaitReason }

export interface PlanContext {
  accounts: Account[]
  usage: Record<string, AccountUsage>
  distribution: Distribution
  now: number
  usable: (engine: Engine, a: Account) => boolean
  warm: (a: Account) => boolean
  standIn: boolean
  recentRuns: Record<string, number>
  engines: Engine[]
  where: WorkWhere
  relayable: boolean
  pcOnline: boolean
  platform: Device['kind']
}

const RELAY_PATIENCE_MS = 2 * 60_000
const RECENT_MS = 7 * 86_400_000
const SMALL = { chat: 14_000, task: 30_000, routine: 14_000 }
const UNKNOWN = 1_000_000
const OPEN = new Set<JobState>(['pending', 'running', 'waiting'])

export const cloudBubbleId = (jobId: string) => `msg-cloud-${jobId}`

export function planExecution(ctx: PlanContext): Plan {
  if (ctx.platform !== 'desktop' && ctx.relayable && ctx.where !== 'cloud' && (ctx.where === 'pc' || ctx.pcOnline)) return { relay: true }
  const order: Engine[] = ctx.where === 'cloud' ? ['cloud'] : ctx.where === 'pc' ? ['local'] : ['local', 'cloud']
  const live = ctx.accounts.filter((a) => !a.deletedAt)
  let wait: Wait = { waitUntil: null }
  let anyEngine = false
  for (const engine of order.filter((e) => ctx.engines.includes(e))) {
    anyEngine = true
    const pick = pickAccount(live, ctx.usage, {
      engine,
      now: ctx.now,
      distribution: ctx.distribution,
      usable: (a) => ctx.usable(engine, a),
      recentRuns: ctx.recentRuns,
      warm: engine === 'cloud' ? ctx.warm : undefined,
      standIn: ctx.standIn,
    })
    if ('account' in pick) return { engine, account: pick.account }
    wait = sooner(wait, pick)
  }
  return { waitUntil: wait.waitUntil, reason: anyEngine ? pauseReason(wait) : 'no-engine' }
}

const pauseReason = (w: Wait): WaitReason => (w.waitUntil === null ? 'accounts' : w.retry ? 'retry' : 'limits')

function unsent(notes: string | undefined, sent: string | undefined): string | undefined {
  if (!notes || !sent || !notes.startsWith(sent)) return notes
  return notes.slice(sent.length).trim() || undefined
}

function upsertActivity(list: Activity[] = [], activity: Activity): Activity[] {
  const i = list.findIndex((a) => a.id === activity.id)
  if (i === -1) return [...list, activity]
  return list.map((a, k) => (k === i ? { ...a, status: activity.status, ...(activity.label ? { label: activity.label, detail: activity.detail } : {}) } : a))
}

function settleSteps(list: Activity[] = [], prefix: string, except?: string): Activity[] {
  return list.map((a) => (a.status === 'running' && a.id.startsWith(prefix) && a.id !== except ? { ...a, status: 'done' } : a))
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
  placing: boolean
  gear: Gear
  size?: number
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

  send(threadId: string, said: string, voice = false, files: Attachment[] = [], aside = ''): string {
    const now = this.now()
    const text = [withFiles(said, files), aside].filter(Boolean).join('\n\n')
    appendMessage({ threadId, role: 'user', text: said, files: files.length ? files : undefined, createdAt: now, voice: voice || undefined })
    const active = Object.values(store.get().jobs).find((j) => j.threadId === threadId && j.kind === 'chat' && OPEN.has(j.state) && this.ownsJob(j))
    if (active && !this.inCloud(active.id)) {
      if (!voice || active.voice) this.addNote(active, text)
      else {
        patchJob(active.id, { voice: true })
        this.addNote(active, `${text}\n\n${voicePrompt()}`)
      }
      return active.id
    }
    return this.enqueue({ kind: 'chat', threadId, prompt: text, createdAt: now, voice: voice || undefined }).id
  }

  private inCloud(jobId: string): boolean {
    return this.running.get(jobId)?.engine === 'cloud'
  }

  private addNote(job: Job, text: string): void {
    const entry = this.running.get(job.id)
    if (entry?.run && !entry.placing && !filesIn(text).length) {
      entry.steered.push(text)
      return entry.run.steer(text)
    }
    const notes = store.get().jobs[job.id]?.notes
    patchJob(job.id, { notes: notes ? `${notes}\n\n${text}` : text })
    if (entry?.run) void this.flushNotes(job.id)
  }

  startTask(taskId: string, message = '', files: Attachment[] = []): void {
    const task = store.get().tasks[taskId]
    if (!task || task.deletedAt) return
    const fresh = task.status === 'saved'
    const again = task.status === 'done' || undefined
    const prompt = fresh ? '' : withFiles(message, files)
    if (fresh && message) patchTask(taskId, { goal: `${task.goal}\n\n${message}` })
    if (files.length) patchTask(taskId, { files: [...(task.files ?? []), ...files] })
    const active = this.jobForTask(taskId)
    if (active && OPEN.has(active.state)) {
      if (!prompt) return
      if (!this.ownsJob(active)) return void this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt })
      if (this.running.get(active.id)?.run) patchTask(taskId, { status: 'running' })
      return this.addNote(active, prompt)
    }
    patchTask(taskId, { status: 'queued', waitUntil: null, startedAt: this.now() })
    this.enqueue({ kind: 'task', threadId: task.threadId, taskId, prompt, again })
  }

  runRoutine(routineId: string): void {
    const s = store.get()
    const routine = s.routines[routineId]
    if (!routine) return
    const prompt = roundPrompt(routine, s, s.settings.name, this.now())
    patchRoutine(routineId, { lastRunAt: this.now() })
    this.enqueue({ kind: 'routine', threadId: routine.threadId, routineId, prompt, pin: routine.runOn === 'auto' ? undefined : routine.runOn })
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
      if (!this.ownsJob(job)) continue
      if (job.handedOver && this.deps.platform === 'desktop' && (job.state === 'pending' || job.state === 'waiting')) patchJob(job.id, { pin: undefined, handedOver: undefined })
      if (job.state !== 'running' || this.running.has(job.id)) continue
      if (job.engine === 'cloud' && job.cloud) this.reattach.add(job.id)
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
        else if (this.orphaned(job)) this.orphan(job)
        else this.forward(job.id)
        continue
      }
      if (job.state === 'pending' || (job.state === 'waiting' && (job.waitUntil === null || job.waitUntil <= now))) void this.drive(job.id)
    }
    this.prune(now)
  }

  wake(): void {
    for (const job of Object.values(store.get().jobs)) if (job.state === 'waiting' && this.ownsJob(job)) void this.drive(job.id)
  }

  async handOver(): Promise<number> {
    const s = store.get()
    const cloud = this.deps.engines.cloud
    if (!cloud || cloud.available?.() === false || !s.accounts.some((a) => cloudReady(a, s.secrets) && (a.kind !== 'chatgpt' || s.settings.standIn))) return 0
    const drives: Promise<void>[] = []
    for (const [jobId, entry] of [...this.running]) {
      const job = store.get().jobs[jobId]
      if (!job || entry.engine !== 'local' || (job.pin ?? s.settings.workWhere) === 'pc') continue
      this.release(jobId)
      entry.run?.stop()
      this.closeBubble(entry.messageId)
      const task = job.taskId ? store.get().tasks[job.taskId] : undefined
      const steps = (task?.steps ?? []).filter((a) => a.status === 'done').map((a) => a.label)
      const notes = [handOverPrompt(steps, job.kind === 'chat' ? entry.text : ''), this.undelivered(jobId, entry)].filter(Boolean).join('\n\n')
      let id = jobId
      if (job.target === 'pc' && job.origin !== s.deviceId) {
        finishRelay(jobId)
        id = this.enqueue({ kind: job.kind, threadId: job.threadId, taskId: job.taskId, routineId: job.routineId, prompt: job.prompt, createdAt: job.createdAt, voice: job.voice }, false).id
      }
      patchJob(id, { state: 'pending', pin: 'cloud', handedOver: true, engine: undefined, sessionId: undefined, checkpoint: undefined, notes })
      drives.push(this.drive(id))
    }
    await Promise.all(drives)
    return drives.length
  }

  private closeBubble(messageId: string | null): void {
    const m = messageId ? store.get().messages[messageId] : undefined
    if (!m) return
    const empty = !m.text.trim() && !m.taskRefs?.length && !m.activity?.length
    patchMessage(m.id, empty ? { pending: false, deletedAt: this.now() } : { pending: false })
  }

  private forward(jobId: string): void {
    const entry = this.running.get(jobId)
    if (!entry?.run) return
    for (const m of Object.values(store.get().messages)) {
      if (m.jobId !== jobId || !m.approval || m.approval.state === 'pending' || entry.answered.has(m.approval.id)) continue
      entry.answered.add(m.approval.id)
      entry.run.approve(m.approval.id, m.approval.state === 'allowed')
    }
    void this.flushNotes(jobId)
  }

  private place(text: string, engine: Engine): Promise<string> {
    return this.deps.place?.(text, engine) ?? Promise.resolve(text)
  }

  private async flushNotes(jobId: string): Promise<void> {
    const entry = this.running.get(jobId)
    const notes = store.get().jobs[jobId]?.notes
    if (!entry?.run || !entry.session || entry.placing || !notes) return
    entry.placing = true
    const placed = await this.place(notes, entry.engine).catch(() => null)
    entry.placing = false
    if (placed === null || this.running.get(jobId) !== entry) return
    entry.steered.push(notes)
    entry.run.steer(placed)
    patchJob(jobId, { notes: unsent(store.get().jobs[jobId]?.notes, notes) })
    return this.flushNotes(jobId)
  }

  private stranded(job: Job, now: number): boolean {
    const s = store.get()
    if (!this.deps.claim || this.deps.platform === 'desktop' || this.yielded.has(job.id) || (job.pin ?? s.settings.workWhere) === 'pc') return false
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

  private orphaned(job: Job): boolean {
    const entry = this.running.get(job.id)
    const cloud = this.deps.cloud
    return entry?.engine === 'cloud' && entry.session !== null && job.cloud?.run === entry.session && !!cloud?.collected && !cloud.known(entry.session)
  }

  private orphan(job: Job): void {
    const run = job.cloud!.run
    const task = job.taskId ? store.get().tasks[job.taskId] : undefined
    const bubble = store.get().messages[cloudBubbleId(job.id)]
    const finished = job.kind === 'routine' || (job.kind === 'task' ? !task || task.status !== 'running' : !!bubble && !bubble.pending)
    if (finished) this.cloudSettled(job.id, run, 'done')
    else this.cloudLost(job.id, run)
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
    if (job.phase === 'verifying' && job.taskId) this.endCheck(job.taskId, job.id, false)
    if (job.target === 'pc' && job.origin !== store.get().deviceId) finishRelay(job.id)
    else patchJob(job.id, { state, error })
  }

  private endCheck(taskId: string, jobId: string, ok: boolean): void {
    const step = store.get().tasks[taskId]?.steps.find((a) => a.id === `check-${jobId}`)
    if (step?.status !== 'running') return
    patchTask(taskId, (t) => ({ steps: upsertActivity(t.steps, { ...step, label: ok ? this.deps.text('checked') : step.label, status: ok ? 'done' : 'error' }) }))
  }

  private enqueue(input: Pick<Job, 'kind' | 'threadId' | 'prompt'> & Partial<Pick<Job, 'taskId' | 'routineId' | 'createdAt' | 'pin' | 'voice' | 'links' | 'whole' | 'again'>>, drive = true): Job {
    const now = this.now()
    const job: Job = { id: uid('j'), state: 'pending', waitUntil: null, attempts: 0, origin: store.get().deviceId, createdAt: now, updatedAt: now, ...input }
    upsertJob(job)
    if (drive) void this.drive(job.id)
    return job
  }

  private subject(job: Job) {
    const s = store.get()
    const task = job.taskId ? s.tasks[job.taskId] : undefined
    const routine = job.routineId ? s.routines[job.routineId] : undefined
    return { task, routine, text: [task?.title, task?.goal, routine?.title, job.prompt, job.notes].filter(Boolean).join('\n') }
  }

  private gear(job: Job): Gear {
    const { task, routine, text } = this.subject(job)
    return gearFor(text, { thrifty: store.get().settings.thrifty, links: job.links || task?.links || routine?.links })
  }

  private state(job: Job, account: Account): string | undefined {
    const { routine, text } = this.subject(job)
    if (account.kind === 'chatgpt' || (!routine?.builtin && !needsStanding(text))) return undefined
    const s = store.get()
    const now = this.now()
    return standing(s, now, { learning: learnLines(s, now), days: routine?.builtin === 'week' ? WEEK_DAYS : undefined })
  }

  private context(job: Job): PlanContext {
    const s = store.get()
    const now = this.now()
    const gear = this.gear(job)
    const recentRuns: Record<string, number> = {}
    for (const j of Object.values(s.jobs)) if (j.accountId && now - j.createdAt < RECENT_MS) recentRuns[j.accountId] = (recentRuns[j.accountId] ?? 0) + 1
    return {
      accounts: s.accounts,
      usage: s.usage,
      distribution: s.settings.distribution,
      now,
      usable: (engine, a) => usableFor(engine, a, s),
      warm: (a) => this.deps.cloud?.warm(a.id, gear) ?? false,
      standIn: s.settings.standIn,
      recentRuns,
      engines: (['local', 'cloud'] as Engine[]).filter((e) => {
        const adapter = this.deps.engines[e]
        return adapter !== undefined && adapter.available?.() !== false
      }),
      where: job.pin ?? s.settings.workWhere,
      relayable: !job.holder,
      pcOnline: pcOnline(s.devices, now),
      platform: this.deps.platform,
    }
  }

  private localRunning(): number {
    return [...this.running.values()].filter((e) => e.engine === 'local').length
  }

  private async drive(jobId: string): Promise<void> {
    const job = store.get().jobs[jobId]
    if (!job || !OPEN.has(job.state) || this.running.has(jobId)) return
    const me = store.get().deviceId
    if (this.deps.claim && job.target === 'pc' && job.origin !== me && job.holder !== me) return this.claimRelay(job)
    if (this.reattach.has(jobId)) {
      const account = job.cloud && this.deps.engines.cloud?.available?.() !== false ? store.get().accounts.find((a) => a.id === job.cloud!.account) : undefined
      if (account) return this.launch(job, 'cloud', account)
      this.reattach.delete(jobId)
    }
    if (this.abandoned(job)) return this.settle(job, 'done')
    if (job.kind === 'task' && store.get().settings.pauseAll) return
    const into = job.kind !== 'routine' && this.sibling(job)
    if (into) return job.kind === 'chat' && this.inCloud(into.id) ? undefined : this.merge(job, into)
    const plan = planExecution(this.context(job))
    if ('relay' in plan) {
      patchJob(jobId, { target: 'pc', state: 'pending' })
      return
    }
    if ('waitUntil' in plan) return this.wait(job, plan.waitUntil, plan.reason)
    if (plan.engine === 'local' && this.localRunning() >= (this.deps.maxParallel ?? 3)) return
    const helper = plan.engine === 'local' ? this.executor() : null
    if (helper && 'waitUntil' in helper) return this.wait(job, helper.waitUntil, pauseReason(helper))
    await this.launch(job, plan.engine, plan.account, helper?.account ?? null)
  }

  private executor() {
    const s = store.get()
    return executorFor({ accounts: s.accounts, usage: s.usage, settings: s.settings, now: this.now(), usable: (a) => usableHere(a, s) })
  }

  private wait(job: Job, waitUntil: number | null, reason: WaitReason): void {
    const paused = job.state === 'waiting'
    patchJob(job.id, { state: 'waiting', waitUntil: waitUntil ?? this.now() + 5 * 60_000 })
    if (job.taskId) patchTask(job.taskId, { status: 'waiting', waitUntil })
    const told = this.notice(job.id)
    if (told && (paused || (told.text === 'retry' && reason !== 'limits'))) {
      if (told.text !== reason) patchMessage(told.id, { text: reason })
      return
    }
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

  private notice(jobId: string): Message | undefined {
    return Object.values(store.get().messages)
      .filter((m) => m.jobId === jobId && m.kind === 'limit' && !m.deletedAt)
      .sort((a, b) => b.createdAt - a.createdAt)[0]
  }

  private system(engine: Engine, account: Account): string {
    const where = engine === 'local' ? 'pc' : account.kind === 'chatgpt' ? 'chatgpt' : 'cloud'
    return systemPrompt({ settings: store.get().settings, memory: this.deps.memory(), now: this.now(), where, dirs: engine === 'local' ? this.deps.dirs : undefined })
  }

  private keeps(job: Job, engine: Engine, account: Account, mark: SessionMark | undefined): boolean {
    if (engine !== 'local' || !store.get().settings.thrifty) return true
    return keepSession(mark, { now: this.now(), account: account.id, gear: this.gear(job), system: markOf(this.system(engine, account)), small: SMALL[job.kind] })
  }

  private loaded(job: Job, engine: Engine, account: Account, resume: string | undefined): Gear {
    const wanted = this.gear(job)
    const s = store.get()
    const known = [job.taskId ? s.tasks[job.taskId]?.session : undefined, s.threads[job.threadId]?.sessions.local]
    const mark = engine === 'local' && resume ? known.find((x) => x?.sessionId === resume)?.mark : undefined
    return mark && isWarm(mark, this.now(), account.id) ? richest([wanted, mark.gear]) : wanted
  }

  private conversation(job: Job, engine: Engine, account: Account): { resume?: string; prompt: string } {
    const turn = this.turn(job, engine, account)
    return job.voice ? { ...turn, prompt: `${turn.prompt}\n\n${voicePrompt()}` } : turn
  }

  private turn(job: Job, engine: Engine, account: Account): { resume?: string; prompt: string } {
    const notes = job.notes ? `\n\n${job.notes}` : ''
    const s = store.get()
    const task = job.taskId ? s.tasks[job.taskId] : undefined
    if (job.phase === 'verifying') {
      if (job.engine === engine && job.sessionId) return { resume: job.sessionId, prompt: verifyPrompt() + notes }
      return { prompt: `${task ? taskPrompt(task, job.prompt) : job.prompt}\n\n${verifyPrompt()}${notes}` }
    }
    if (job.engine === engine && job.sessionId) return { resume: job.sessionId, prompt: continuePrompt() + notes }
    if (job.whole) return { prompt: job.prompt + notes }
    if (job.kind === 'chat') {
      const last = s.threads[job.threadId]?.sessions[engine]
      const session = last && !isGpt(last.sessionId) && this.keeps(job, engine, account, last.mark) ? last : undefined
      const missed = this.threadMessages(job.threadId).filter((m) => m.createdAt < job.createdAt && (!session || m.createdAt > session.seenAt))
      const context = transcript(missed, !!session, new Set(s.accounts.filter((a) => a.kind === 'chatgpt').map((a) => a.id)))
      return { resume: session?.sessionId, prompt: (context ? `${context}\n\n${job.prompt}` : job.prompt) + notes }
    }
    const own = task?.session?.engine === engine && !isGpt(task.session.sessionId) ? task.session : undefined
    if (own && (!job.again || this.keeps(job, engine, account, own.mark))) return { resume: own.sessionId, prompt: (job.prompt || continuePrompt()) + notes }
    return { prompt: (task ? taskPrompt(task, job.prompt, this.question(task)) : job.prompt) + notes }
  }

  private question(task: Task): string | undefined {
    return this.threadMessages(task.threadId).findLast((m) => m.kind === 'question' && m.taskRefs?.includes(task.id))?.text
  }

  private bubble(job: Job): Message | undefined {
    if (job.kind !== 'chat') return undefined
    return Object.values(store.get().messages).find((m) => m.jobId === job.id && m.role === 'assistant' && m.pending)
  }

  private title(job: Job): string {
    const s = store.get()
    if (job.taskId) return s.tasks[job.taskId]?.title ?? ''
    if (job.routineId) return s.routines[job.routineId]?.title ?? ''
    return ''
  }

  private async launch(job: Job, engine: Engine, account: Account, executor: Account | null = null): Promise<void> {
    const adapter = this.deps.engines[engine]!
    const s = store.get()
    const { resume, prompt } = this.conversation(job, engine, account)
    const own = resume !== undefined && resume === job.sessionId
    let bubble = this.bubble(job)
    if (engine === 'cloud' && bubble && bubble.id !== cloudBubbleId(job.id)) {
      this.closeBubble(bubble.id)
      bubble = undefined
    }
    const entry: Running = {
      run: null,
      engine,
      account,
      attempts: job.attempts,
      resumed: resume,
      sent: job.notes,
      steered: [],
      session: null,
      messageId: engine === 'cloud' && job.kind === 'chat' ? cloudBubbleId(job.id) : (bubble?.id ?? null),
      text: engine === 'cloud' ? '' : (bubble?.text ?? ''),
      refs: [],
      answered: new Set(),
      stopped: false,
      placing: false,
      gear: this.loaded(job, engine, account, resume),
    }
    this.running.set(job.id, entry)
    const attach = this.reattach.delete(job.id) && own
    patchJob(job.id, { state: 'running', engine, accountId: account.id, waitUntil: null, attempts: job.attempts + 1, ...(own ? {} : { sessionId: undefined, checkpoint: undefined }) })
    if (job.taskId) patchTask(job.taskId, { status: 'running', waitUntil: null })
    try {
      const secret = engine === 'local' ? await this.deps.secret(account.id) : null
      const placed = await this.place(prompt, engine)
      if (this.running.get(job.id) !== entry) return
      entry.run = await adapter.start(
        {
          jobId: job.id,
          kind: job.kind,
          title: this.title(job),
          account,
          secret,
          prompt: placed,
          resume,
          attach,
          checkpoint: own ? job.checkpoint : undefined,
          budgetUsd: job.kind === 'routine' ? s.settings.routineBudgetUsd : s.settings.taskBudgetUsd,
          system: this.system(engine, account),
          gear: entry.gear,
          state: this.state(job, account),
          model: currentModel(job.kind === 'task' ? s.settings.model : s.settings.chatModel),
          effort: job.kind === 'task' ? s.settings.taskEffort : 'medium',
          permission: s.settings.permission,
          threadId: job.threadId,
          taskId: job.taskId,
          routineId: job.routineId,
          origin: s.deviceId,
          createdAt: job.createdAt,
          executor,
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
      if (e instanceof Requeue) return this.requeue(job.id)
      this.onEvent(job.id, { type: 'error', message: e instanceof Error ? e.message : String(e) })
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

  private filesFor(job: Pick<Job | CloudJob, 'kind' | 'threadId' | 'createdAt'> | undefined, goal: string): Attachment[] {
    if (!job) return []
    const messages = this.threadMessages(job.threadId)
    const sent = messages.filter((m) => job.kind === 'chat' && m.role === 'user' && m.createdAt >= job.createdAt).flatMap((m) => m.files ?? [])
    const known = [...messages, ...Object.values(store.get().tasks).filter((t) => t.threadId === job.threadId)].flatMap((x) => x.files ?? [])
    const named = known.filter((f) => goal.includes(f.name) || goal.includes(f.id))
    return [...new Map([...sent, ...named].map((f) => [f.id, f])).values()]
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
        files: (goal) => this.filesFor(job, goal),
        material: this.deps.material,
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
    if (entry.engine === 'cloud') return this.cloudBubble(job, entry.account.id).id
    if (entry.messageId) return entry.messageId
    entry.messageId = appendMessage({ threadId: job.threadId, role: 'assistant', text: '', pending: true, jobId, accountId: entry.account.id }).id
    return entry.messageId
  }

  private cloudBubble(job: Pick<CloudJob, 'id' | 'threadId' | 'createdAt'>, accountId?: string): Message {
    const id = cloudBubbleId(job.id)
    return store.get().messages[id] ?? appendMessage({ id, threadId: job.threadId, role: 'assistant', text: '', pending: true, jobId: job.id, accountId, createdAt: job.createdAt + 1 })
  }

  private onEvent(jobId: string, e: RunEvent): void {
    const entry = this.running.get(jobId)
    const job = store.get().jobs[jobId]
    if (!entry || !job) return
    const now = this.now()
    switch (e.type) {
      case 'session':
        this.bindSession(job, entry, e.sessionId, e.url ?? null)
        break
      case 'checkpoint':
        patchJob(jobId, { checkpoint: e.checkpoint })
        break
      case 'text':
        if (e.delta) {
          if (job.phase !== 'verifying') setLive(jobId, { text: (store.get().live[jobId]?.text ?? '') + e.text })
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
      case 'tokens':
        entry.size = e.size
        entry.gear = e.gear ?? entry.gear
        spentLocal(job, e.use, now)
        break
      case 'rate-limit':
        setUsage(entry.account.id, (u) => applyRateLimit(u, e.info, now), emptyUsage())
        break
      case 'limit-hit':
        setUsage(e.account ?? entry.account.id, (u) => ({ ...u, blockedUntil: e.resetsAt ?? now + 15 * 60_000, checkedAt: now }), emptyUsage())
        this.requeue(jobId)
        break
      case 'usage':
        setUsage(e.account, (u) => applyUsageSnapshot(u, e.snapshot, now), emptyUsage())
        break
      case 'executor-lost':
        this.refuse(jobId, e.account, e.error)
        break
      case 'done': {
        if (store.get().usage[entry.account.id]?.error) setUsage(entry.account.id, accepted, emptyUsage())
        const text = job.kind === 'task' ? e.text || entry.text : entry.text || e.text
        if (this.verifies(job, entry)) this.check(jobId, text)
        else this.finish(jobId, job.phase === 'verifying' && passed(text) ? '' : text)
        break
      }
      case 'error':
        if (e.account) this.refuse(jobId, entry.account.id, e.account)
        else this.fail(jobId, e.message)
        break
    }
  }

  private refuse(jobId: string, accountId: string, error: string): void {
    setUsage(accountId, (u) => refused(u, error, this.now()), emptyUsage())
    this.requeue(jobId, this.deps.recheck?.(accountId))
  }

  private verifies(job: Job, entry: Running): boolean {
    const task = job.taskId ? store.get().tasks[job.taskId] : undefined
    return job.kind === 'task' && entry.engine === 'local' && store.get().settings.verifyTasks && job.phase !== 'verifying' && !!task && !task.deletedAt && task.status === 'running'
  }

  private check(jobId: string, text: string): void {
    const job = store.get().jobs[jobId]
    this.release(jobId)
    if (!job?.taskId) return
    patchJob(jobId, { phase: 'verifying', state: 'pending', waitUntil: null })
    patchTask(job.taskId, (t) => ({ summary: text || t.summary, steps: upsertActivity(t.steps, { id: `check-${jobId}`, label: this.deps.text('checking'), status: 'running', at: this.now() }) }))
    void this.drive(jobId)
  }

  private bindSession(job: Job, entry: Running, sessionId: string, url: string | null): void {
    entry.session = sessionId
    const cloud = entry.engine === 'cloud' ? { run: sessionId, account: entry.account.id, url: url ?? (job.cloud?.run === sessionId ? job.cloud.url : undefined), redo: job.cloud?.redo } : job.cloud
    patchJob(job.id, { sessionId, notes: unsent(store.get().jobs[job.id]?.notes, entry.sent), cloud })
    entry.sent = undefined
    if (job.kind === 'chat') {
      if (entry.engine === 'cloud') this.cloudBubble(job, entry.account.id)
      const prev = store.get().threads[job.threadId]?.sessions[entry.engine]
      const seenAt = prev && prev.sessionId === entry.resumed ? prev.seenAt : job.createdAt
      if (prev?.sessionId !== sessionId || prev.accountId !== entry.account.id || prev.seenAt !== seenAt) {
        setThreadSession(job.threadId, entry.engine, { sessionId, accountId: entry.account.id, seenAt })
      }
    }
    if (job.taskId) patchTask(job.taskId, { session: { engine: entry.engine, sessionId, accountId: entry.account.id, ...(cloud?.url && entry.engine === 'cloud' ? { url: cloud.url } : {}) } })
    this.forward(job.id)
  }

  private recordActivity(jobId: string, job: Job, activity: Activity): void {
    setLive(jobId, { activity: activity.status === 'running' ? activity.label : null })
    if (job.taskId) patchTask(job.taskId, (t) => ({ steps: upsertActivity(t.steps, activity).slice(-200) }))
    else {
      const id = this.ensureMessage(jobId)
      if (id) patchMessage(id, (m) => ({ activity: upsertActivity(m.activity, activity).slice(-60) }))
    }
  }

  private requeue(jobId: string, first?: Promise<void>): void {
    const entry = this.running.get(jobId)
    if (!entry) return
    entry.stopped = true
    entry.run?.stop()
    this.running.delete(jobId)
    setLive(jobId, null)
    patchJob(jobId, { state: 'pending', attempts: entry.attempts, notes: this.undelivered(jobId, entry) })
    if (first) void first.catch(() => undefined).then(() => this.drive(jobId))
    else void this.drive(jobId)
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
    if (entry?.session && job) this.remember(job, entry)
    queueMicrotask(() => this.tick())
    return entry
  }

  private remember(job: Job, entry: Running): void {
    const at = this.now()
    const local = entry.engine === 'local'
    const mark = (before: SessionMark | undefined) =>
      local ? { mark: { at, size: entry.size ?? before?.size ?? UNKNOWN, gear: entry.gear, account: entry.account.id, system: markOf(this.system(entry.engine, entry.account)) } } : {}
    const session = store.get().threads[job.threadId]?.sessions[entry.engine]
    if (job.kind === 'chat' && session?.sessionId === entry.session) setThreadSession(job.threadId, entry.engine, { ...session, seenAt: at, ...mark(session.mark) })
    if (job.taskId && local) patchTask(job.taskId, (t) => (t.session?.sessionId === entry.session ? { session: { ...t.session, ...mark(t.session.mark) } } : {}))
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
    this.conclude(job, entry, text)
    const late = unsent(job.notes, entry.sent)
    if (!late) return
    if (job.kind === 'chat') this.enqueue({ kind: 'chat', threadId: job.threadId, prompt: late, voice: job.voice })
    else if (job.taskId && !this.abandoned(job)) this.startTask(job.taskId, late)
  }

  private conclude(job: Job, entry: Running, text: string): void {
    const jobId = job.id
    const now = this.now()
    if (job.phase === 'verifying' && job.taskId) this.endCheck(job.taskId, jobId, true)
    this.settle(job, 'done')
    if (job.kind === 'task' && job.taskId) {
      const task = store.get().tasks[job.taskId]
      if (task && task.status !== 'needs-you' && task.status !== 'cancelled' && !task.deletedAt) {
        const summary = text || task.summary || ''
        patchTask(job.taskId, { status: 'done', summary, finishedAt: now })
        appendMessage({ threadId: job.threadId, role: 'assistant', kind: 'task-update', text: firstParagraph(summary), taskRefs: [job.taskId], jobId })
        this.deps.notify('done', this.deps.text('taskDone', { title: task.title }), firstParagraph(summary))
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

  deliverRoutine(run: { routineId?: string; threadId: string; seed: string; jobId?: string; accountId?: string }, text: string, created: string[] = []): void {
    const reply = parseReply(text)
    if (reply.quiet || (!reply.body && !reply.tasks.length && !created.length)) return
    const routine = run.routineId ? store.get().routines[run.routineId] : undefined
    const refs = [...created, ...this.createBriefTasks(reply.tasks, run.threadId, run.seed, routine?.id)]
    const kind = routine?.builtin === 'week' ? undefined : routine?.builtin
    appendMessage({ id: `msg-${run.seed}`, threadId: run.threadId, role: 'assistant', text: reply.body, taskRefs: refs, kind, jobId: run.jobId, accountId: run.accountId })
    this.deps.notify(kind ?? (routine?.builtin ? 'plan' : 'checkin'), routine?.title ?? 'Ensemble', firstParagraph(reply.body), run.seed)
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

  cloudStarted(job: CloudJob, at: number): void {
    this.cloudStep(job, { n: 1, at, text: this.deps.text('gptWorking') }, true)
  }

  cloudStep(job: CloudJob, step: RunStep, running: boolean): void {
    const id = `cloud-${job.id}-${step.n}`
    const activity: Activity = { id, label: step.text, status: running ? 'running' : 'done', at: step.at }
    const prefix = `cloud-${job.id}-`
    if (job.taskId) {
      if (store.get().tasks[job.taskId]) patchTask(job.taskId, (t) => ({ steps: settleSteps(upsertActivity(t.steps, activity), prefix, id).slice(-200) }))
    } else if (job.kind === 'chat') {
      patchMessage(this.cloudBubble(job).id, (m) => ({ activity: settleSteps(upsertActivity(m.activity, activity), prefix, id).slice(-60) }))
    }
    if (this.running.has(job.id)) setLive(job.id, { activity: running ? step.text : null })
  }

  async cloudTool(job: CloudJob, tool: RunTool): Promise<void> {
    if (tool.name === UNREADABLE) return this.problem(job.threadId, job.id, this.deps.text('gptUnread'))
    const outcome = await handleTool(
      { name: tool.name, input: tool.input, threadId: job.threadId, taskId: job.taskId },
      {
        startTask: (id) => this.startTask(id),
        notify: (title, body) => this.deps.notify('needs-you', title, body),
        asked: (question) => this.deps.notify('needs-you', this.deps.text('needsYou'), question),
        device: store.get().deviceId,
        origin: job.origin,
        files: (goal) => this.filesFor(job, goal),
        onTaskCreated: job.kind === 'chat' ? (id) => patchMessage(this.cloudBubble(job).id, (m) => ({ taskRefs: [...(m.taskRefs ?? []), id] })) : undefined,
      },
    )
    if (isGpt(job.run)) for (const what of refusals(outcome)) this.problem(job.threadId, job.id, this.deps.text('gptRefused', { what }))
  }

  private problem(threadId: string, jobId: string, text: string): void {
    appendMessage({ threadId, role: 'event', kind: 'error', text, jobId })
  }

  cloudOutput(job: CloudJob, file: { id: string; name: string; path: string }): void {
    addOutput({ id: file.id, name: file.name, kind: fileKind(file.name), where: { type: 'repo', path: file.path }, taskId: job.taskId })
  }

  cloudResult(job: CloudJob, answer: RunResult, info: RunInfo | null): void {
    const result = answer.needs ? { ...answer, text: this.deps.text('cloudNeeds', { what: answer.needs }) } : answer
    const s = store.get()
    const now = this.now()
    const prefix = `cloud-${job.id}-`
    if (job.kind === 'probe') {
      const account = info ? s.accounts.find((a) => a.id === info.account) : undefined
      if (account && (account.cloud || account.kind === 'chatgpt') && result.status !== 'failed') upsertAccount({ ...account, cloud: { ...account.cloud, testedAt: result.at } })
      return
    }
    if (result.usage) spentCloud({ ...job, kind: job.kind }, result.usage, result.at)
    if (result.silent) this.problem(job.threadId, job.id, this.deps.text('gptHelper', { url: result.silent.url }))
    const accountId = info?.account
    const task = job.taskId ? s.tasks[job.taskId] : undefined
    const open = !!task && !task.deletedAt && task.status !== 'cancelled'
    if (task) patchTask(task.id, (t) => ({ steps: settleSteps(t.steps, prefix) }))
    const refs = job.taskId ? [job.taskId] : undefined
    if (result.status === 'failed') {
      if (open) patchTask(task.id, { status: 'failed', summary: result.text, finishedAt: now })
      if (job.kind === 'chat') patchMessage(this.cloudBubble(job).id, (m) => ({ pending: false, activity: settleSteps(m.activity, prefix) }))
      appendMessage({ id: `err-cloud-${job.id}`, threadId: job.threadId, role: 'event', kind: 'error', text: result.text, jobId: job.id, taskRefs: refs })
      return
    }
    if (job.kind === 'task') {
      if (!open) return
      if (result.status === 'ask') {
        patchTask(task.id, { status: 'needs-you' })
        appendMessage({ id: cloudBubbleId(job.id), threadId: job.threadId, role: 'assistant', kind: 'question', text: result.text, taskRefs: refs, jobId: job.id, accountId })
        this.deps.notify('needs-you', this.deps.text('needsYou'), firstParagraph(result.text), `cloud-${job.id}`)
        return
      }
      patchTask(task.id, { status: 'done', summary: result.text, finishedAt: now })
      appendMessage({ id: cloudBubbleId(job.id), threadId: job.threadId, role: 'assistant', kind: 'task-update', text: firstParagraph(result.text), taskRefs: refs, jobId: job.id, accountId })
      this.deps.notify('done', this.deps.text('taskDone', { title: task.title }), firstParagraph(result.text), `cloud-${job.id}`)
      return
    }
    if (job.kind === 'routine') return this.deliverRoutine({ routineId: job.routineId, threadId: job.threadId, seed: `cloud-${job.id}`, jobId: job.id, accountId }, result.text)
    patchMessage(this.cloudBubble(job, accountId).id, (m) => ({ text: result.text, pending: false, accountId: accountId ?? m.accountId, activity: settleSteps(m.activity, prefix) }))
  }

  cloudSettled(jobId: string, run: string, status: RunResult['status'], late: string[] = []): void {
    const job = store.get().jobs[jobId]
    this.reattach.delete(jobId)
    if (!job || !OPEN.has(job.state) || job.cloud?.run !== run) return
    const entry = this.release(jobId)
    const notes = [...late, unsent(store.get().jobs[jobId]?.notes, entry?.sent)].filter(Boolean).join('\n\n')
    this.settle(job, status === 'failed' ? 'failed' : 'done')
    if (notes && job.taskId) this.startTask(job.taskId, notes)
  }

  private connect(job: Pick<Job, 'taskId' | 'routineId'>): void {
    const s = store.get()
    if (job.taskId && s.tasks[job.taskId]) patchTask(job.taskId, { links: true })
    if (job.routineId && s.routines[job.routineId]) patchRoutine(job.routineId, { links: true })
  }

  cloudLost(jobId: string, run: string, why?: HandBack): boolean {
    const job = store.get().jobs[jobId]
    if (!job?.cloud || !OPEN.has(job.state) || job.cloud.run !== run) return true
    const entry = this.release(jobId)
    const redo = job.cloud.redo ?? 0
    const url = job.cloud.url ?? ''
    if (why === 'links') this.connect(job)
    if (why || redo < 1) {
      if (!why && isGpt(run)) this.problem(job.threadId, jobId, this.deps.text('gptSilent', { url }))
      this.forget(job, 'cloud', run)
      patchJob(jobId, {
        state: 'pending',
        engine: undefined,
        sessionId: undefined,
        checkpoint: undefined,
        cloud: { ...job.cloud, run: '', redo: why ? redo : redo + 1 },
        links: job.links || why === 'links' || undefined,
        notes: this.undelivered(jobId, entry),
      })
      void this.drive(jobId)
      return true
    }
    const message = this.deps.text(isGpt(run) ? 'gptLost' : 'cloudLost', { url })
    this.settle(job, 'failed', message)
    if (entry?.messageId) patchMessage(entry.messageId, { pending: false })
    if (job.taskId) patchTask(job.taskId, { status: 'failed', summary: message, finishedAt: this.now() })
    appendMessage({ threadId: job.threadId, role: 'event', kind: 'error', text: message, jobId, taskRefs: job.taskId ? [job.taskId] : undefined })
    return true
  }

  cloudTakeOver(job: CloudJob, url: string | null, why?: HandBack): boolean {
    if (why === 'links') this.connect(job)
    const s = store.get()
    const task = job.taskId ? s.tasks[job.taskId] : undefined
    const routine = job.routineId ? s.routines[job.routineId] : undefined
    const bubble = s.messages[cloudBubbleId(job.id)]
    if (job.kind === 'task' && task && !task.deletedAt && (task.status === 'running' || task.status === 'queued' || task.status === 'waiting')) this.startTask(task.id)
    else if (job.kind === 'routine' && routine && !routine.deletedAt && (routine.lastRunAt ?? 0) <= job.createdAt) this.runRoutine(routine.id)
    else if (job.kind === 'chat' && bubble?.pending && why) {
      this.closeBubble(bubble.id)
      this.enqueue({ kind: 'chat', threadId: job.threadId, prompt: job.prompt, whole: true, links: why === 'links' || undefined })
    } else if (job.kind === 'chat' && bubble?.pending) {
      patchMessage(bubble.id, { pending: false })
      appendMessage({ threadId: job.threadId, role: 'event', kind: 'error', text: this.deps.text(isGpt(job.run) ? 'gptLostChat' : 'cloudLostChat', { url: url ?? '' }), jobId: job.id })
    }
    return true
  }

  cloudGone(jobId: string, run: string): void {
    const job = store.get().jobs[jobId]
    if (!job || !OPEN.has(job.state) || job.cloud?.run !== run) return
    this.release(jobId)
    patchJob(jobId, { state: 'done' })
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
