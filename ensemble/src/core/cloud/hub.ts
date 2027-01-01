import type { Account, AccountUsage } from '../types'
import type { CloudSeen } from '../store'
import { store } from '../store'
import { setUsage } from '../actions'
import { DEFAULT_CLOUD_STARTS } from '../accounts'
import { addCloudStart, cloudStartsToday, emptyUsage } from '../limits'
import { nextUtcMidnight } from '../time'
import { uid } from '../ids'
import { gitBlobSha, GitHubError, missingRight, type PullComment } from '../github/api'
import { equip } from '../github/setup'
import type { RepoSync } from '../github/sync'
import { GPT_PREFIX, HELPER_PREFIX, isGpt, order, readAnswer, RUN as GPT_RUN, stateText } from './chatgpt'
import { FireError, fireRoutine } from './fire'
import { serves } from './gear'
import { closeOrder, openOrder, publishAnswer } from './pulls'
import { learnLines } from '../learn/text'
import {
  cancelPath,
  filePath,
  firePayload,
  inboxDir,
  jobPath,
  movedPath,
  notePath,
  parseRunTree,
  runBranch,
  runInfoPath,
  runOf,
  RUN_PREFIX,
  type CloudJob,
  type Gear,
  type RunAlive,
  type RunInfo,
  type RunJobTree,
  type RunResult,
  type RunStep,
  type RunTool,
} from './protocol'

export type HandBack = 'limit' | 'links' | 'deaf'

export interface CloudApply {
  started(job: CloudJob, at: number): void
  step(job: CloudJob, step: RunStep, running: boolean): void
  tool(job: CloudJob, tool: RunTool): Promise<void>
  output(job: CloudJob, file: { id: string; name: string; path: string }): void
  result(job: CloudJob, result: RunResult, info: RunInfo | null): void
  settled(jobId: string, run: string, status: RunResult['status'], late: string[]): void
  lost(jobId: string, run: string, why?: HandBack): boolean
  takeOver(job: CloudJob, run: string, why?: HandBack): boolean
  gone(jobId: string, run: string): void
}

export interface HubDeps {
  repo(): RepoSync | null
  fetch: typeof globalThis.fetch
  token(accountId: string): Promise<string | null>
  apply: CloudApply
  now?: () => number
}

export interface DispatchRequest {
  job: Omit<CloudJob, 'run'>
  account: Account
  keepAliveMin: number
  gear?: Gear
  resume?: string
  fresh?: boolean
}

export interface Dispatched {
  run: string
  url: string | null
  fired: boolean
}

export interface CloudTest {
  since: number
  url: string | null
  started: boolean
}

export class ResumeGone extends Error {
  constructor() {
    super('cloud run is gone')
  }
}

interface RunView {
  run: string
  info: RunInfo | null
  infoSha: string | null
  committed: boolean
  jobs: Map<string, CloudJob>
  jobShas: Map<string, string>
  marks: Set<string>
  head: string | null
  pushedAt: number | null
  aliveSha: string | null
  alive: RunAlive | null
  tree: Record<string, RunJobTree>
  started: number | null
  comments: PullComment[]
  commentsEtag: string | null
  deafAt: number | null
}

const MINUTE = 60_000
const WAKE_MARGIN_MS = 90_000
const FRESH_MS = 10_000
const ALIVE_MS = 5 * MINUTE
const DEAF_MS = 2 * MINUTE
const COLD_MS = 4.5 * MINUTE
const LIMIT_MS = 15 * MINUTE
const HEAVY_TOKENS = 40_000
const START_GRACE_MS = 10 * MINUTE
const STALE_MS = 30 * MINUTE
const IDLE_GRACE_MS = 3 * MINUTE
const AWAY_MS = 10 * MINUTE
const CLEAN_AFTER_MS = 60 * MINUTE
const DEAD_MS = 24 * 60 * MINUTE
const GIVE_UP_MS = 7 * DEAD_MS
const GPT_START_MS = 30 * MINUTE
const GPT_ANSWER_MS = 180 * MINUTE
const GPT_PAUSE_MS = 300 * MINUTE
const BORN = /gpt-r?([0-9a-z]{8})[0-9a-z]{10}(?:-\d+)?$/

const emptySeen = (): CloudSeen => ({ steps: {}, tools: {}, files: [], results: [] })

function parse<T>(text: string): T {
  return JSON.parse(text) as T
}

export class CloudHub {
  private runs = new Map<string, RunView>()
  private blobs = new Map<string, string>()
  private heads = new Map<string, string>()
  private refsEtag: string | null = null
  private reported = new Set<string>()
  private written = new Map<string, { at: number; text: string }[]>()
  private collecting: Promise<void> | null = null
  private collectedAt = 0
  collected = false

  constructor(private deps: HubDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  ready(): boolean {
    return this.deps.repo() !== null
  }

  known(run: string): boolean {
    return this.runs.has(run)
  }

  url(run: string): string | null {
    return this.runs.get(run)?.info?.sessionUrl ?? null
  }

  private tests(accountId: string): { v: RunView; id: string }[] {
    const mine = [...this.runs.values()].filter((v) => v.info?.account === accountId)
    return mine.flatMap((v) => this.openJobs(v).flatMap((id) => (v.jobs.get(id)!.kind === 'probe' ? [{ v, id }] : [])))
  }

  testing(accountId: string): CloudTest | null {
    const [last] = this.tests(accountId).sort((a, b) => b.v.info!.firedAt - a.v.info!.firedAt)
    return last ? { since: last.v.info!.firedAt, url: last.v.info!.sessionUrl ?? null, started: last.v.started !== null } : null
  }

  warm(accountId: string, need: Gear = 'lean'): boolean {
    return this.queueable(accountId, need, this.now()).length > 0
  }

  private view(run: string): RunView {
    let v = this.runs.get(run)
    if (!v) {
      v = { run, info: null, infoSha: null, committed: false, jobs: new Map(), jobShas: new Map(), marks: new Set(), head: null, pushedAt: null, aliveSha: null, alive: null, tree: {}, started: null, comments: [], commentsEtag: null, deafAt: null }
      this.runs.set(run, v)
    }
    return v
  }

  private lastPush(v: RunView): number {
    return Math.max(v.alive?.at ?? 0, v.pushedAt ?? 0, v.info?.firedAt ?? 0)
  }

  private closed(v: RunView, job: string): boolean {
    return !!v.tree[job]?.result || v.marks.has(`${job}.cancel`) || v.marks.has(`${job}.moved`) || !!v.alive?.done.includes(job)
  }

  private openJobs(v: RunView): string[] {
    return [...v.jobs.keys()].filter((j) => !this.closed(v, j))
  }

  private idle(v: RunView, now: number): boolean {
    const a = v.alive
    return !!a && !a.ended && a.current === null && a.until !== null && a.until - now > WAKE_MARGIN_MS && this.openJobs(v).length === 0 && now - this.lastPush(v) < ALIVE_MS
  }

  private starting(v: RunView, now: number): boolean {
    return !v.head && !!v.info && now - v.info.firedAt < START_GRACE_MS
  }

  private busy(v: RunView, now: number): boolean {
    const a = v.alive
    const expired = !!a && a.current === null && a.until !== null && now > a.until
    return !!a && !a.ended && !expired && (a.current !== null || this.openJobs(v).length > 0) && now - this.lastPush(v) < STALE_MS
  }

  private gear(v: RunView): Gear {
    return v.alive?.gear ?? v.info?.gear ?? 'all'
  }

  private deaf(v: RunView, job: CloudJob, now: number): boolean {
    const a = v.alive
    return !!a && !a.ended && a.current === null && typeof a.rest === 'number' && job.sentAt !== undefined && now - Math.max(job.sentAt, a.rest) > DEAF_MS
  }

  private tooLong(v: RunView, kind: CloudJob['kind'], now: number): boolean {
    const { tokens = 0, rest } = v.alive ?? {}
    return tokens > HEAVY_TOKENS && (kind === 'task' || now - (rest ?? now) > COLD_MS)
  }

  private chatting(v: RunView): boolean {
    return this.openJobs(v).every((id) => v.jobs.get(id)!.kind === 'chat')
  }

  private queueable(accountId: string, need: Gear, now: number): RunView[] {
    const mine = [...this.runs.values()].filter((v) => v.info?.account === accountId && !v.info.pr && !v.alive?.limit && (v.deafAt === null || this.lastPush(v) > v.deafAt) && serves(this.gear(v), need))
    const rank = (v: RunView) => (this.idle(v, now) ? 0 : this.starting(v, now) ? 1 : this.busy(v, now) ? 2 : 3)
    return mine.filter((v) => rank(v) < 3).sort((a, b) => rank(a) - rank(b))
  }

  async dispatch(req: DispatchRequest): Promise<Dispatched> {
    const repo = this.deps.repo()
    if (!repo) throw new Error('no repository')
    if (req.account.kind === 'chatgpt') return this.order(repo, req, this.now())
    if (!req.fresh && this.now() - this.collectedAt > FRESH_MS) {
      await repo.pull()
      await this.collect().catch(() => undefined)
    }
    const now = this.now()
    const { id, cloud } = req.account
    const { kind } = req.job
    const usage = store.get().usage[id]
    const left = (cloud?.startsPerDay ?? DEFAULT_CLOUD_STARTS) - cloudStartsToday(usage, now)
    const blockedUntil = usage?.cloudBlockedUntil && usage.cloudBlockedUntil > now ? usage.cloudBlockedUntil : null
    const choosy = left > 1 && !blockedUntil
    const options = req.fresh ? [] : this.queueable(id, req.gear ?? 'lean', now).filter((v) => !choosy || !this.tooLong(v, kind, now))
    const join = (v: RunView) => this.idle(v, now) || (kind === 'chat' && this.chatting(v))
    if (req.resume) {
      const v = options.find((x) => x.run === req.resume)
      if (!v || !join(v)) throw new ResumeGone()
      return this.join(repo, v, req)
    }
    const next = options.find(join) ?? (left <= 0 || blockedUntil || kind !== 'chat' ? options[0] : undefined)
    if (next) return this.join(repo, next, req)
    if (blockedUntil) throw new FireError(429, 'cloud blocked', blockedUntil)
    if (left <= 0) {
      setUsage(id, (u) => ({ ...u, cloudBlockedUntil: nextUtcMidnight(now), cloudCheckedAt: now }), emptyUsage())
      throw new FireError(429, 'no cloud starts left today', nextUtcMidnight(now))
    }
    return this.fire(repo, req, now)
  }

  private async join(repo: RepoSync, v: RunView, req: DispatchRequest): Promise<Dispatched> {
    await this.enqueue(repo, v, req)
    return { run: v.run, url: v.info?.sessionUrl ?? null, fired: false }
  }

  private async fire(repo: RepoSync, req: DispatchRequest, now: number): Promise<Dispatched> {
    const routine = req.account.cloud?.routineId
    const token = routine ? await this.deps.token(req.account.id) : null
    if (!routine || !token) {
      setUsage(req.account.id, (u) => ({ ...u, cloudError: 'token', cloudCheckedAt: now }), emptyUsage())
      throw new FireError(401, 'routine token missing')
    }
    const starting = [...this.runs.values()].filter((v) => !v.info?.pr && this.starting(v, now))
    const gear = await equip(repo, req.gear ?? 'lean', starting.map((v) => this.gear(v)))
    const run = uid('r')
    let fired
    try {
      fired = await fireRoutine(this.deps.fetch, routine, token, firePayload(run, repo.branch), now)
    } catch (e) {
      if (e instanceof FireError) {
        const reason = e.reason
        if (reason === 'limit') setUsage(req.account.id, (u) => ({ ...u, cloudBlockedUntil: e.retryAt, cloudCheckedAt: now }), emptyUsage())
        if (reason === 'token' || reason === 'routine') setUsage(req.account.id, (u) => ({ ...u, cloudError: reason, cloudCheckedAt: now }), emptyUsage())
      }
      throw e
    }
    setUsage(req.account.id, (u) => addCloudStart(u, now, store.get().deviceId), emptyUsage())
    const v = this.view(run)
    v.info = { run, account: req.account.id, device: store.get().deviceId, firedAt: now, keepAliveMin: req.keepAliveMin, sessionId: fired.sessionId ?? undefined, sessionUrl: fired.url ?? undefined, gear }
    await this.enqueue(repo, v, req)
    return { run, url: fired.url, fired: true }
  }

  private async order(repo: RepoSync, req: DispatchRequest, now: number): Promise<Dispatched> {
    if (req.resume) throw new ResumeGone()
    const { id } = req.account
    const pausedUntil = store.get().usage[id]?.cloudBlockedUntil ?? 0
    if (pausedUntil > now && !req.fresh) throw new FireError(429, 'cloud blocked', pausedUntil)
    if (req.job.kind === 'probe') for (const { v, id: probe } of this.tests(id)) await this.cancel(v.run, probe)
    const run = uid(GPT_RUN)
    let pull
    try {
      pull = await openOrder(repo.gh, repo.branch, run, order(run, req.job, stateText(store.get(), now, learnLines(store.get(), now))))
    } catch (e) {
      if (!missingRight(e)) throw e
      this.cloudState(id, now, { cloudError: 'rights' })
      throw new FireError(403, 'no right to open pull requests')
    }
    const v = this.view(run)
    v.info = { run, account: id, device: store.get().deviceId, firedAt: now, keepAliveMin: 0, sessionUrl: pull.url, pr: pull.number }
    try {
      await this.enqueue(repo, v, req)
    } catch (e) {
      this.runs.delete(run)
      await closeOrder(repo.gh, run, pull.number)
      throw e
    }
    if (store.get().usage[id]?.cloudError) this.cloudState(id, now, { cloudError: null })
    return { run, url: pull.url, fired: true }
  }

  private cloudState(accountId: string, now: number, patch: Pick<AccountUsage, 'cloudError' | 'cloudBlockedUntil'>): void {
    setUsage(accountId, (u) => ({ ...u, ...patch, cloudCheckedAt: now }), emptyUsage())
  }

  private async enqueue(repo: RepoSync, v: RunView, req: DispatchRequest): Promise<void> {
    const job: CloudJob = { ...req.job, run: v.run, gear: req.gear, sentAt: this.now() }
    const changes = [{ path: jobPath(v.run, job.id), content: JSON.stringify(job, null, 2) }]
    if (!v.committed && v.info) changes.push({ path: runInfoPath(v.run), content: JSON.stringify(v.info, null, 2) })
    await repo.commit(changes, 'ensemble: cloud')
    v.committed = true
    v.jobs.set(job.id, job)
  }

  async note(run: string, jobId: string, text: string): Promise<void> {
    const repo = this.deps.repo()
    if (!repo) return
    const at = this.now()
    await repo.commit([{ path: notePath(run, jobId, at), content: JSON.stringify({ n: at, at, text }) }], 'ensemble: cloud')
    this.written.set(jobId, [...(this.written.get(jobId) ?? []), { at, text }])
  }

  async cancel(run: string, jobId: string): Promise<void> {
    await this.mark(run, jobId, cancelPath(run, jobId), 'cancel')
  }

  async moved(run: string, jobId: string): Promise<void> {
    await this.mark(run, jobId, movedPath(run, jobId), 'moved')
  }

  private async mark(run: string, jobId: string, path: string, kind: 'cancel' | 'moved'): Promise<void> {
    const repo = this.deps.repo()
    if (!repo) return
    await repo.commit([{ path, content: '{}' }], 'ensemble: cloud')
    const v = this.runs.get(run)
    v?.marks.add(`${jobId}.${kind}`)
    if (isGpt(run)) await closeOrder(repo.gh, run, v?.info?.pr)
  }

  collect(): Promise<void> {
    this.collecting ??= this.collectOnce().finally(() => (this.collecting = null))
    return this.collecting
  }

  private async blob(repo: RepoSync, sha: string): Promise<string> {
    const cached = this.blobs.get(sha)
    if (cached !== undefined) return cached
    const text = await repo.gh.blob(sha)
    this.blobs.set(sha, text)
    return text
  }

  private async collectOnce(): Promise<void> {
    const repo = this.deps.repo()
    if (!repo) return
    const now = this.now()
    await this.readInbox(repo, await repo.list('cloud'), now)
    const refs = await repo.gh.matchingRefs(RUN_PREFIX, this.refsEtag)
    if (refs !== 'unchanged') {
      this.refsEtag = refs.etag
      this.heads = new Map(refs.refs.flatMap((r) => (runOf(r.branch) ? [[runOf(r.branch)!, r.sha] as const] : [])))
      for (const run of this.heads.keys()) this.view(run)
    }
    let failure: unknown = null
    for (const v of [...this.runs.values()]) {
      try {
        await this.readPull(repo, v, now)
        await this.readRun(repo, v)
        await this.applyRun(repo, v)
      } catch (e) {
        failure ??= e
      }
    }
    await this.checkLost(repo, now)
    try {
      await this.cleanup(repo, now)
    } catch (e) {
      failure ??= e
    }
    this.pruneSeen()
    const live = new Set<string>()
    for (const v of this.runs.values()) {
      for (const tree of Object.values(v.tree)) {
        for (const s of tree.steps) live.add(s.sha)
        for (const t of tree.tools) live.add(t.sha)
        if (tree.result) live.add(tree.result)
      }
      for (const sha of v.jobShas.values()) live.add(sha)
    }
    for (const sha of [...this.blobs.keys()]) if (!live.has(sha)) this.blobs.delete(sha)
    this.collected = true
    this.collectedAt = now
    if (failure) throw failure
  }

  private async readInbox(repo: RepoSync, files: Map<string, string>, now: number): Promise<void> {
    const present = new Set<string>()
    const jobs = new Map<string, Set<string>>()
    const marks = new Map<string, Set<string>>()
    for (const [path, sha] of files) {
      let m = /^cloud\/runs\/([\w-]+)\.json$/.exec(path)
      if (m) {
        const v = this.view(m[1])
        present.add(m[1])
        v.committed = true
        if (v.infoSha !== sha) {
          v.info = parse<RunInfo>(await this.blob(repo, sha))
          v.infoSha = sha
        }
        continue
      }
      m = /^cloud\/inbox\/([\w-]+)\/([\w-]+)\.json$/.exec(path)
      if (m) {
        const v = this.view(m[1])
        present.add(m[1])
        if (!jobs.has(m[1])) jobs.set(m[1], new Set())
        jobs.get(m[1])!.add(m[2])
        if (v.jobShas.get(m[2]) !== sha) {
          v.jobs.set(m[2], parse<CloudJob>(await this.blob(repo, sha)))
          v.jobShas.set(m[2], sha)
        }
        continue
      }
      m = /^cloud\/inbox\/([\w-]+)\/([\w-]+\.(?:cancel|moved))$/.exec(path)
      if (m) {
        present.add(m[1])
        if (!marks.has(m[1])) marks.set(m[1], new Set())
        marks.get(m[1])!.add(m[2])
      }
    }
    for (const v of [...this.runs.values()]) {
      const listed = jobs.get(v.run) ?? new Set()
      const fresh = !v.committed || (v.info !== null && now - v.info.firedAt < START_GRACE_MS && !present.has(v.run))
      for (const id of [...v.jobs.keys()]) {
        if (listed.has(id) || fresh) continue
        v.jobs.delete(id)
        v.jobShas.delete(id)
      }
      for (const mark of marks.get(v.run) ?? []) v.marks.add(mark)
      if (!present.has(v.run) && !this.heads.has(v.run) && !fresh) this.runs.delete(v.run)
    }
  }

  private async readPull(repo: RepoSync, v: RunView, now: number): Promise<void> {
    const [id] = this.openJobs(v)
    if (!v.info?.pr || !id || this.heads.has(v.run)) return
    const { account, pr } = v.info
    try {
      const got = await repo.gh.comments(pr, v.commentsEtag)
      if (got !== 'unchanged') [v.comments, v.commentsEtag] = [got.comments, got.etag]
    } catch (e) {
      if (missingRight(e)) return void (store.get().usage[account]?.cloudError === 'rights' || this.cloudState(account, now, { cloudError: 'rights' }))
      if (e instanceof GitHubError && (e.status === 404 || e.status === 410)) return
      throw e
    }
    const { started, answer } = readAnswer(v.comments, id, now)
    v.started = started
    if (answer) {
      const head = await publishAnswer(repo.gh, v.run, id, answer, now)
      if (head) this.heads.set(v.run, head)
      await closeOrder(repo.gh, v.run, pr)
      const usage = store.get().usage[account]
      if (usage?.cloudError || usage?.cloudBlockedUntil) this.cloudState(account, now, { cloudError: null, cloudBlockedUntil: null })
    } else if (started !== null && !this.seen(v.run).steps[id]) {
      this.deps.apply.started(v.jobs.get(id)!, started)
      this.markSeen(v.run, (x) => ({ ...x, steps: { ...x.steps, [id]: 1 } }))
    }
  }

  private async readRun(repo: RepoSync, v: RunView): Promise<void> {
    const head = this.heads.get(v.run) ?? null
    if (head === v.head) return
    if (head === null) {
      v.head = null
      return
    }
    const commit = await repo.gh.commit(head)
    const parsed = parseRunTree(await repo.gh.tree(commit.tree, true))
    if (parsed.alive && parsed.alive !== v.aliveSha) {
      v.alive = parse<RunAlive>(await this.blob(repo, parsed.alive))
      v.aliveSha = parsed.alive
    }
    v.tree = parsed.jobs
    v.pushedAt = commit.date
    v.head = head
  }

  private seen(run: string): CloudSeen {
    return store.get().cloudSeen[run] ?? emptySeen()
  }

  private markSeen(run: string, update: (s: CloudSeen) => CloudSeen): void {
    store.set((s) => ({ cloudSeen: { ...s.cloudSeen, [run]: update(s.cloudSeen[run] ?? emptySeen()) } }))
  }

  private async applyRun(repo: RepoSync, v: RunView): Promise<void> {
    const device = store.get().deviceId
    for (const [id, tree] of Object.entries(v.tree)) {
      const job = v.jobs.get(id)
      if (!job) continue
      const ignored = v.marks.has(`${id}.moved`) || v.marks.has(`${id}.cancel`)
      const result = tree.result && !this.seen(v.run).results.includes(id) ? parse<RunResult>(await this.blob(repo, tree.result)) : null
      const won = !!result && !ignored && (await repo.claim(`cloud-done-${id}`, result.at, device))
      const steps = tree.steps.filter((s) => s.n > (this.seen(v.run).steps[id] ?? 0))
      for (const s of steps) {
        if (!ignored && (!tree.result || won)) this.deps.apply.step(job, parse<RunStep>(await this.blob(repo, s.sha)), !tree.result && s === steps.at(-1))
        this.markSeen(v.run, (x) => ({ ...x, steps: { ...x.steps, [id]: s.n } }))
      }
      for (const t of tree.tools.filter((x) => x.n > (this.seen(v.run).tools[id] ?? 0))) {
        const tool = parse<RunTool>(await this.blob(repo, t.sha))
        if (!ignored && (await repo.claim(`cloud-tool-${id}-${t.n}`, tool.at, device))) await this.deps.apply.tool(job, tool)
        this.markSeen(v.run, (x) => ({ ...x, tools: { ...x.tools, [id]: t.n } }))
      }
      for (const f of tree.files) {
        const key = `${id}/${f.name}`
        if (this.seen(v.run).files.includes(key)) continue
        const path = filePath(id, f.name)
        const claim = `cloud-file-${id}-${(await gitBlobSha(f.name)).slice(0, 12)}`
        if (!ignored && (await repo.claim(claim, job.createdAt, device))) {
          await repo.commit([{ path, sha: f.sha, mode: '100644', type: 'blob' }], 'ensemble: cloud')
          this.deps.apply.output(job, { id: `out-${claim.slice('cloud-file-'.length)}`, name: f.name, path })
        }
        this.markSeen(v.run, (x) => ({ ...x, files: [...x.files, key] }))
      }
      if (result?.needs && !ignored && job.gear !== 'links' && !serves(this.gear(v), 'links')) {
        await this.handBack(repo, v, job, 'links')
        continue
      }
      if (result) {
        if (won && result.silent) this.cloudState(result.silent.account, this.now(), { cloudBlockedUntil: result.at + GPT_PAUSE_MS })
        if (won) this.deps.apply.result(job, result, v.info)
        const late = (this.written.get(id) ?? []).filter((n) => n.at > (result.notes ?? 0)).map((n) => n.text)
        this.written.delete(id)
        if (!v.marks.has(`${id}.moved`)) this.deps.apply.settled(id, v.run, v.marks.has(`${id}.cancel`) ? 'done' : result.status, ignored ? [] : late)
        this.markSeen(v.run, (x) => ({ ...x, results: [...x.results, id] }))
      }
    }
  }

  private away(device: string, now: number): boolean {
    return now - (store.get().devices[device]?.seenAt ?? 0) > AWAY_MS
  }

  private async checkLost(repo: RepoSync, now: number): Promise<void> {
    const device = store.get().deviceId
    for (const v of [...this.runs.values()]) {
      const a = v.alive
      const silent = v.head !== null && now - this.lastPush(v) > STALE_MS
      const over = !!a && (a.ended || !!a.limit || (a.current === null && a.until !== null && now > a.until + IDLE_GRACE_MS))
      if (a?.limit) this.pause(v, a.limit.resetsAt ?? a.at + LIMIT_MS, now)
      for (const [id, job] of v.jobs) {
        const gone = `gone:${v.run}/${id}`
        if (job.origin !== device || !v.marks.has(`${id}.moved`) || this.reported.has(gone)) continue
        this.reported.add(gone)
        this.deps.apply.gone(id, v.run)
      }
      for (const id of this.openJobs(v)) {
        const job = v.jobs.get(id)!
        const sent = v.info?.firedAt ?? job.createdAt
        const pr = v.info?.pr
        const neverStarted = !v.head && now - (pr ? (v.started ?? sent) : sent) > (!pr ? START_GRACE_MS : v.started ? GPT_ANSWER_MS : GPT_START_MS)
        const deaf = this.deaf(v, job, now)
        if (!neverStarted && !silent && !over && !deaf) continue
        if (deaf) v.deafAt = this.lastPush(v)
        await this.handBack(repo, v, job, a?.limit ? 'limit' : deaf ? 'deaf' : undefined)
      }
    }
  }

  private pause(v: RunView, until: number, now: number): void {
    const key = `limit:${v.run}`
    if (this.reported.has(key) || !v.info || until <= now) return
    this.reported.add(key)
    setUsage(v.info.account, (u) => ({ ...u, blockedUntil: Math.max(u.blockedUntil ?? 0, until), checkedAt: now }), emptyUsage())
  }

  private async handBack(repo: RepoSync, v: RunView, job: CloudJob, why?: HandBack): Promise<void> {
    const now = this.now()
    const device = store.get().deviceId
    const key = `${v.run}/${job.id}`
    const mine = job.origin === device
    if (this.reported.has(key) || (!mine && !this.away(job.origin, now))) return
    this.reported.add(key)
    try {
      if (!(await repo.claim(`cloud-lost-${job.id}`, job.createdAt, device))) return
      if (v.info?.pr) this.cloudState(v.info.account, now, { cloudBlockedUntil: now + GPT_PAUSE_MS })
      if (mine ? this.deps.apply.lost(job.id, v.run, why) : this.deps.apply.takeOver(job, v.run, why)) await this.moved(v.run, job.id)
      else this.reported.delete(key)
    } catch {
      this.reported.delete(key)
    }
  }

  private async cleanup(repo: RepoSync, now: number): Promise<void> {
    for (const v of [...this.runs.values()]) {
      const last = this.lastPush(v)
      const seen = this.seen(v.run)
      const handled = [...v.jobs.keys()].every((id) => v.marks.has(`${id}.moved`) || v.marks.has(`${id}.cancel`) || (!!v.tree[id]?.result && seen.results.includes(id)))
      const over = !!v.alive?.ended || now - last > DEAD_MS
      if (!over || !(handled || now - last > GIVE_UP_MS) || now - last < CLEAN_AFTER_MS || (!v.committed && !v.head)) continue
      await repo.removeWhere('cloud', (p) => p === runInfoPath(v.run) || p.startsWith(`${inboxDir(v.run)}/`), 'ensemble: cleanup')
      if (v.head) await repo.gh.deleteRef(runBranch(v.run))
      if (isGpt(v.run)) await closeOrder(repo.gh, v.run, v.info?.pr)
      this.runs.delete(v.run)
      this.heads.delete(v.run)
    }
  }

  async tidy(now: number): Promise<void> {
    const repo = this.deps.repo()
    if (!repo) return
    for (const prefix of [GPT_PREFIX, HELPER_PREFIX]) {
      const got = await repo.gh.matchingRefs(prefix)
      for (const { branch } of got === 'unchanged' ? [] : got.refs) {
        const born = BORN.exec(branch)
        if (!born || this.runs.has(branch.slice(GPT_PREFIX.length)) || now - parseInt(born[1], 36) < DEAD_MS) continue
        await repo.gh.deleteRef(branch)
      }
    }
  }

  private pruneSeen(): void {
    const seen = store.get().cloudSeen
    const stale = Object.keys(seen).filter((run) => !this.runs.has(run))
    if (!stale.length) return
    store.set((s) => {
      const next = { ...s.cloudSeen }
      for (const run of stale) delete next[run]
      return { cloudSeen: next }
    })
  }
}
