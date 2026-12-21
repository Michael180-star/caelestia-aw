import type { BackgroundConfig, BackgroundReport, Platform } from '../platform/types'
import { Runner, type RunnerText } from './runner'
import { availability, cloudReady, DEFAULT_CLOUD_STARTS, GITHUB_SECRET, newAccount, pcOnline, routineSecret, usableHere } from './accounts'
import { heartbeat, patchRoutine, patchSettings, removeAccount, setMemoryDoc, setUsage, upsertAccount, upsertRoutine, upsertThread } from './actions'
import { builtinRoutines, MAIN_THREAD, mainThread } from './defaults'
import type { Account, Job, NotifyKind, Output } from './types'
import { fingerprint, uid } from './ids'
import { addCloudStart, applyUsageSnapshot, emptyUsage } from './limits'
import { importSections, renderForPrompt } from './memory'
import { clearPersisted, loadPersisted, persistChanges, snapshot } from './persist'
import { briefPrompt, checkinPrompt, probePrompt, systemPrompt } from './prompts'
import { previousRun } from './schedule'
import { store, type State, type SyncProblem } from './store'
import { inQuietHours, utcDay } from './time'
import { createGitHub, GitHubError } from './github/api'
import { checkRepo, installCloudFiles } from './github/setup'
import { RepoSync } from './github/sync'
import { allDocKeys } from './sync/docs'
import { storeHost } from './sync/host'
import { CloudEngine } from './cloud/engine'
import { ROUTINE_ID } from './cloud/fire'
import { CloudHub } from './cloud/hub'
import { LocalEngine } from './local/adapter'
import { pairingCode, type Pairing } from './pairing'
import type { ClaudeSetup, SetupFile } from './setupFile'

const TICK_MS = 30_000
const CHECK_MS = 5_000
const PULL_MS = 20_000
const BUSY_PULL_MS = 5_000
const PUSH_MS = 30_000
const URGENT_MS = 1_500
const BEAT_MS = 2 * 60_000
const BACKOFF_MAX_MS = 5 * 60_000
const PROBE_MS = 10 * 60_000
const CATCH_UP_MS = 24 * 3_600_000
const BACKGROUND_MS = 3_000

export type AppText = (key: 'mainThread' | 'brief' | 'checkin' | 'noCloud' | 'subscription' | 'reply' | RunnerText, vars?: Record<string, string>) => string

export interface SetupResult {
  accounts: number
  cloud: number
  problem: SyncProblem | null
}

const open = (j: Job) => j.state === 'pending' || j.state === 'running' || j.state === 'waiting'
const urgent = (key: string) => key.startsWith('/relay/')
const seenCount = (s: State) => Object.values(s.cloudSeen).reduce((n, x) => n + x.results.length, 0)

export function syncProblem(e: unknown): SyncProblem {
  if (!(e instanceof GitHubError)) return 'network'
  if (e.retryAt !== null || e.status === 429) return 'limit'
  if (e.status === 401 || e.status === 403) return 'token'
  return e.status === 404 ? 'missing' : 'github'
}

export function repoName(input: string): string {
  return input
    .trim()
    .replace(/^(https?:\/\/)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
}

export class Ensemble {
  runner!: Runner
  hub!: CloudHub
  private repo: RepoSync | null = null
  private repoKey: string | null = null
  private timers: ReturnType<typeof setInterval>[] = []
  private stopPersist: (() => void) | null = null
  private stopWatch: (() => void) | null = null
  private syncing: Promise<void> | null = null
  private syncingRepo: RepoSync | null = null
  private starting = new Set<string>()
  private pulledAt = 0
  private pushedAt = 0
  private pushSoon = false
  private soonTimer: ReturnType<typeof setTimeout> | null = null
  private backgroundTimer: ReturnType<typeof setTimeout> | null = null
  private backgroundKey: string | null = null
  private live = false
  private failures = 0
  private backoffUntil = 0
  private beatAt = 0
  private expiredDay = ''
  private installed = false

  constructor(
    readonly platform: Platform,
    private text: AppText,
  ) {}

  async start(): Promise<void> {
    await loadPersisted()
    const now = Date.now()
    const s = store.get()
    store.set({ deviceId: s.deviceId || uid('dev') })
    if (!s.threads[MAIN_THREAD]) upsertThread(mainThread(now, this.text('mainThread')))
    this.migrate()
    if (s.settings.onboarded) this.ensureBuiltins()
    await this.refreshSecrets()
    this.stopPersist = persistChanges()
    await this.openRepo()

    const { local, pc } = this.platform
    if (local) {
      store.set({ localStatus: await local.status() })
      local.onStatus((localStatus) => store.set({ localStatus }))
    }
    this.hub = new CloudHub({
      repo: () => this.repo,
      fetch: this.platform.fetch,
      token: (id) => this.platform.secrets.get(routineSecret(id)),
      apply: {
        step: (job, step, running) => this.runner.cloudStep(job, step, running),
        tool: (job, tool) => this.runner.cloudTool(job, tool),
        output: (job, file) => this.runner.cloudOutput(job, file),
        result: (job, result, info) => this.runner.cloudResult(job, result, info),
        settled: (jobId, run, status, late) => this.runner.cloudSettled(jobId, run, status, late),
        lost: (jobId, run) => this.runner.cloudLost(jobId, run),
        takeOver: (job, run) => this.runner.cloudTakeOver(job, this.hub.url(run)),
        gone: (jobId, run) => this.runner.cloudGone(jobId, run),
      },
    })
    const localEngine = local
      ? new LocalEngine(local, {
          settings: () => store.get().settings,
          connectors: () => store.get().connectors,
          ready: () => store.get().localStatus?.state === 'ready',
        })
      : undefined
    this.runner = new Runner({
      engines: { local: localEngine, cloud: new CloudEngine(this.hub, () => store.get().settings.cloudKeepAliveMin) },
      platform: this.platform.kind,
      secret: (id) => this.platform.secrets.get(id),
      notify: (kind, title, body, tag) => this.notify(kind, title, body, tag),
      text: this.text,
      memory: () => renderForPrompt(store.get().memory),
      claim: (key, at) => this.claim(key, at),
      cloud: this.hub,
      dirs: pc ? { output: await pc.outputDir(), plugins: await pc.pluginsDir() } : undefined,
    })
    store.set({ ready: true })
    this.runner.recover()
    this.live = true

    this.every(TICK_MS, () => this.tick())
    this.every(CHECK_MS, () => {
      if (this.syncDue(Date.now())) void this.sync()
    })
    if (local) this.every(PROBE_MS, () => void this.probeLimits())
    this.stopWatch = store.subscribe((next, prev) => {
      if (next.dirty !== prev.dirty && next.dirty.some(urgent)) this.soon()
      const inputs = next.repo !== prev.repo || next.secrets !== prev.secrets || next.accounts !== prev.accounts || next.settings !== prev.settings || next.memory !== prev.memory
      if (inputs || next.deviceId !== prev.deviceId || seenCount(next) !== seenCount(prev)) this.backgroundSoon()
    })
    this.platform.onResume(() => {
      this.tick()
      void this.sync()
      void this.configureBackground(true)
    })
    this.platform.onQuit?.(() => this.quit())
    void this.configureBackground(true)
    this.tick()
    void this.sync()
    void this.probeLimits()
    void this.refreshConnectors()
  }

  stop(): void {
    this.live = false
    for (const t of this.timers) clearInterval(t)
    this.timers = []
    if (this.soonTimer) clearTimeout(this.soonTimer)
    this.soonTimer = null
    if (this.backgroundTimer) clearTimeout(this.backgroundTimer)
    this.backgroundTimer = null
    this.stopWatch?.()
    this.stopPersist?.()
    this.dropRepo()
  }

  private every(ms: number, fn: () => void) {
    this.timers.push(setInterval(fn, ms))
  }

  tick(): void {
    const now = Date.now()
    void this.runDueRoutines(now)
    this.beat(now)
    this.runner.tick()
  }

  private async runDueRoutines(now: number) {
    const s = store.get()
    const desktop = this.platform.kind === 'desktop'
    if (s.settings.pauseAll || (!desktop && (!this.repo || pcOnline(s.devices, now)))) return
    for (const r of Object.values(s.routines)) {
      if (!r.enabled || r.deletedAt || this.starting.has(r.id) || (!desktop && r.runOn === 'pc')) continue
      const due = previousRun(r.schedule, now)
      if (due === null || due <= Math.max(r.lastRunAt ?? 0, r.createdAt, r.updatedAt) || now - due > CATCH_UP_MS) continue
      this.starting.add(r.id)
      const mine = await this.claim(`routine-${r.id}-${due}`, due).catch(() => null)
      this.starting.delete(r.id)
      if (mine === null) continue
      if (mine) this.runner.runRoutine(r.id)
      else patchRoutine(r.id, { lastRunAt: due })
      if (r.schedule.type === 'once') patchRoutine(r.id, { enabled: false })
    }
  }

  private claim(key: string, at: number): Promise<boolean> {
    return this.repo ? this.repo.claim(key, at, store.get().deviceId) : Promise.resolve(true)
  }

  private freeHere(now: number): boolean {
    const s = store.get()
    return (
      this.platform.kind === 'desktop' &&
      s.localStatus?.state === 'ready' &&
      s.accounts.some((a) => a.kind === 'subscription' && !a.deletedAt && availability(a, s.usage[a.id], 'local', now, usableHere(a, s.secrets, s.deviceId)).ok)
    )
  }

  private beat(now: number) {
    const s = store.get()
    const free = this.freeHere(now)
    if (s.devices[s.deviceId]?.freeSubscription === free && now - this.beatAt < BEAT_MS) return
    this.beatAt = now
    heartbeat({ id: s.deviceId, name: this.platform.name, kind: this.platform.kind, seenAt: now, freeSubscription: free })
  }

  private async quit(): Promise<void> {
    if (!this.runner) return
    await this.runner.handOver().catch(() => 0)
    const s = store.get()
    heartbeat({ id: s.deviceId, name: this.platform.name, kind: this.platform.kind, seenAt: Date.now(), freeSubscription: false })
    await this.repo?.push().catch(() => undefined)
  }

  private notify(kind: NotifyKind, title: string, body: string, tag?: string) {
    const s = store.get().settings
    if (!s.notify[kind] || inQuietHours(s.quietFrom, s.quietTo, Date.now())) return
    if (document.visibilityState === 'visible' && document.hasFocus()) return
    void this.platform.notify({ title, body, tag: kind === 'limit' ? kind : tag })
  }

  private syncDue(now: number): boolean {
    if (!this.repo || now < this.backoffUntil) return false
    const busy = Object.values(store.get().jobs).some((j) => open(j) && (j.engine === 'cloud' || j.target === 'pc'))
    if (now - this.pulledAt >= (busy ? BUSY_PULL_MS : PULL_MS)) return true
    return store.get().dirty.length > 0 && (this.pushSoon || now - this.pushedAt >= PUSH_MS)
  }

  hurry(): void {
    this.soon()
  }

  private soon(): void {
    if (this.soonTimer || !this.repo) return
    this.soonTimer = setTimeout(() => {
      this.soonTimer = null
      this.pushSoon = true
      void this.sync()
    }, URGENT_MS)
  }

  sync(): Promise<void> {
    if (this.syncing && this.syncingRepo === this.repo) return this.syncing
    const next = () => this.syncOnce()
    const run: Promise<void> = (this.syncing ?? Promise.resolve()).then(next, next).finally(() => {
      if (this.syncing === run) this.syncing = null
    })
    this.syncing = run
    this.syncingRepo = this.repo
    return run
  }

  private async syncOnce() {
    const repo = this.repo
    if (!repo) return
    const now = Date.now()
    store.set({ syncStatus: 'syncing' })
    let failure: unknown = null
    const attempt = async (step: () => Promise<unknown>) => {
      try {
        if (repo === this.repo) await step()
      } catch (e) {
        failure ??= e
      }
    }
    await attempt(() => repo.pull())
    if (!failure) {
      this.pulledAt = now
      await attempt(() => this.dedupeAccounts())
      if (!this.installed) await attempt(async () => (this.installed = (await installCloudFiles(repo.gh, repo), true)))
      if (store.get().dirty.length && (this.pushSoon || now - this.pushedAt >= PUSH_MS)) {
        this.pushSoon = false
        await attempt(async () => {
          await repo.push()
          this.pushedAt = Date.now()
        })
      }
      await attempt(() => this.hub.collect())
      if (this.expiredDay !== utcDay(now)) await attempt(async () => (await repo.expireClaims(now), (this.expiredDay = utcDay(now))))
    }
    if (repo !== this.repo) return
    if (failure) {
      this.failures++
      const retryAt = failure instanceof GitHubError ? (failure.retryAt ?? 0) : 0
      this.backoffUntil = Math.max(retryAt, now + Math.min(BACKOFF_MAX_MS, CHECK_MS * 2 ** this.failures))
    } else {
      this.failures = 0
      this.backoffUntil = 0
    }
    store.set({ syncStatus: failure ? 'error' : 'idle', syncError: failure ? syncProblem(failure) : null })
    this.runner.tick()
  }

  private async openRepo(): Promise<void> {
    const config = store.get().repo
    const token = config ? await this.platform.secrets.get(GITHUB_SECRET).catch(() => null) : null
    const key = config && token ? `${config.name}\n${config.branch}\n${token}` : ''
    if (key === this.repoKey) return
    this.repo?.close()
    this.repoKey = key
    this.repo = config && token ? new RepoSync(createGitHub({ repo: config.name, token, fetch: this.platform.fetch }), storeHost(), config.branch) : null
    this.installed = false
    this.failures = 0
    this.backoffUntil = 0
    store.set({ syncStatus: this.repo ? 'idle' : 'off', syncError: null })
  }

  private dropRepo(): void {
    this.repo?.close()
    this.repo = null
    this.repoKey = null
  }

  async connectRepo(name: string, token: string): Promise<SyncProblem | null> {
    const repo = repoName(name)
    const secret = token.trim()
    const info = await checkRepo(createGitHub({ repo, token: secret, fetch: this.platform.fetch }))
    await this.platform.secrets.set(GITHUB_SECRET, secret)
    this.dropRepo()
    store.set((s) => ({
      repo: { name: repo, branch: info.defaultBranch },
      secrets: { ...s.secrets, [GITHUB_SECRET]: true },
      ...(s.repo?.name === repo ? {} : { synced: {}, dirty: allDocKeys(s), cloudSeen: {} }),
    }))
    await this.openRepo()
    await this.sync()
    return store.get().syncError
  }

  async disconnectRepo(): Promise<void> {
    await this.platform.secrets.remove(GITHUB_SECRET)
    store.set((s) => ({ repo: null, secrets: { ...s.secrets, [GITHUB_SECRET]: false } }))
    await this.openRepo()
  }

  private async routineTokens(): Promise<Record<string, string>> {
    const s = store.get()
    const routines: Record<string, string> = {}
    for (const a of s.accounts) {
      const token = cloudReady(a, s.secrets) ? await this.platform.secrets.get(routineSecret(a.id)) : null
      if (token) routines[a.id] = token
    }
    return routines
  }

  async pairingCode(): Promise<string | null> {
    const s = store.get()
    const github = s.repo ? await this.platform.secrets.get(GITHUB_SECRET) : null
    if (!s.repo || !github) return null
    return pairingCode({ repo: s.repo.name, github, routines: await this.routineTokens() })
  }

  private async backgroundConfig(): Promise<BackgroundConfig | null> {
    const s = store.get()
    const github = s.repo && s.settings.onboarded ? await this.platform.secrets.get(GITHUB_SECRET) : null
    if (!s.repo || !github) return null
    return {
      repo: s.repo.name,
      branch: s.repo.branch,
      github,
      device: s.deviceId,
      routines: await this.routineTokens(),
      system: systemPrompt({ settings: s.settings, memory: renderForPrompt(s.memory), now: null, where: 'cloud' }),
      prompts: { brief: briefPrompt(s.settings.name), checkin: checkinPrompt() },
      texts: { taskDone: this.text('taskDone', { title: '{title}' }), needsYou: this.text('needsYou'), reply: this.text('reply') },
      seen: Object.values(s.cloudSeen).flatMap((x) => x.results),
    }
  }

  private backgroundSoon() {
    if (!this.platform.background || this.backgroundTimer) return
    this.backgroundTimer = setTimeout(() => {
      this.backgroundTimer = null
      void this.configureBackground()
    }, BACKGROUND_MS)
  }

  private async configureBackground(force = false): Promise<void> {
    if (!this.platform.background) return
    const config = await this.backgroundConfig().catch(() => null)
    const key = JSON.stringify(config)
    if (!this.live || (!force && key === this.backgroundKey)) return
    const report = await this.platform.background(config).catch(() => undefined)
    if (report === undefined) return
    this.backgroundKey = key
    this.applyReport(report)
  }

  private applyReport(report: BackgroundReport | null) {
    const s = store.get()
    const today = utcDay(Date.now())
    for (const start of report?.starts ?? []) {
      if (utcDay(start.at) === today && s.accounts.some((a) => a.id === start.account)) setUsage(start.account, (u) => addCloudStart(u, start.at, s.deviceId), emptyUsage())
    }
  }

  async pair(p: Pairing): Promise<SyncProblem | null> {
    const problem = await this.connectRepo(p.repo, p.github)
    for (const [id, token] of Object.entries(p.routines)) await this.platform.secrets.set(routineSecret(id), token)
    store.set((s) => ({ secrets: { ...s.secrets, ...Object.fromEntries(Object.keys(p.routines).map((id) => [routineSecret(id), true])) } }))
    return problem
  }

  async importSetup(file: SetupFile): Promise<SetupResult> {
    const problem = file.github ? await this.connectRepo(file.github.repo, file.github.token) : null
    for (const c of file.claude) await this.importClaude(c)
    if (file.claude.some((c) => c.existingLogin) && store.get().localStatus?.state === 'missing') void this.platform.local?.install().catch(() => undefined)
    return { accounts: file.claude.length, cloud: file.claude.filter((c) => c.routine).length, problem }
  }

  private async importClaude(c: ClaudeSetup): Promise<void> {
    const s = store.get()
    const print = c.setupToken ? await fingerprint(c.setupToken) : null
    const live = s.accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt)
    const same = live.find((a) => (c.existingLogin && a.existingLogin && a.device === s.deviceId) || (print !== null && a.fingerprint === print) || (!!c.routine && a.cloud?.routineId === c.routine.id))
    const taken = new Set(live.map((a) => a.name))
    const base = c.name ?? this.text('subscription')
    let name = base
    for (let n = 2; !same && taken.has(name); n++) name = `${base} ${n}`
    const account = same ?? newAccount('subscription', name, s.accounts)
    if (c.setupToken) await this.platform.secrets.set(account.id, c.setupToken)
    if (c.routine) await this.platform.secrets.set(routineSecret(account.id), c.routine.token)
    upsertAccount({
      ...account,
      name: same && !c.name ? account.name : name,
      existingLogin: c.existingLogin || (account.existingLogin && !c.setupToken),
      device: c.existingLogin ? s.deviceId : account.device,
      share: c.share ?? account.share,
      weeklyReservePct: c.allowPct === undefined ? account.weeklyReservePct : 100 - c.allowPct,
    })
    if (c.setupToken) await this.saveSecret(account.id, c.setupToken)
    if (c.routine) await this.saveCloudAccess(account.id, c.routine.id, c.routine.token, c.routine.startsPerDay)
  }

  async saveCloudAccess(accountId: string, routineId: string, token: string, startsPerDay?: number): Promise<void> {
    const account = store.get().accounts.find((a) => a.id === accountId)
    const id = routineId.trim()
    if (!account || account.kind !== 'subscription' || !ROUTINE_ID.test(id)) throw new Error('routine')
    const key = routineSecret(accountId)
    if (token.trim()) await this.platform.secrets.set(key, token.trim())
    else if (!store.get().secrets[key]) throw new Error('token')
    store.set((s) => ({ secrets: { ...s.secrets, [key]: true } }))
    const changed = account.cloud?.routineId !== id
    upsertAccount({ ...account, cloud: { routineId: id, startsPerDay: startsPerDay ?? account.cloud?.startsPerDay ?? DEFAULT_CLOUD_STARTS, testedAt: changed ? undefined : account.cloud?.testedAt } })
    setUsage(accountId, (u) => ({ ...u, cloudError: null, cloudBlockedUntil: null }), emptyUsage())
  }

  async removeCloudAccess(accountId: string): Promise<void> {
    const account = store.get().accounts.find((a) => a.id === accountId)
    await this.platform.secrets.remove(routineSecret(accountId))
    store.set((s) => ({ secrets: { ...s.secrets, [routineSecret(accountId)]: false } }))
    if (account?.cloud) upsertAccount({ ...account, cloud: undefined })
  }

  async testCloud(accountId: string): Promise<string | null> {
    const account = store.get().accounts.find((a) => a.id === accountId)
    if (!account?.cloud || !this.repo) throw new Error(this.text('noCloud'))
    const now = Date.now()
    const job = { id: uid('probe'), kind: 'probe' as const, title: 'Test', prompt: probePrompt(), system: '', threadId: MAIN_THREAD, origin: store.get().deviceId, createdAt: now }
    const { url } = await this.hub.dispatch({ job, account, keepAliveMin: 0, fresh: true })
    void this.sync()
    return url
  }

  private async dedupeAccounts() {
    for (const twin of store.get().accounts) {
      const s = store.get()
      if (twin.deletedAt || !twin.fingerprint) continue
      const keeper = s.accounts
        .filter((a) => !a.deletedAt && a.fingerprint === twin.fingerprint)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]
      if (keeper.id === twin.id) continue
      const secret = s.secrets[twin.id] && !s.secrets[keeper.id] ? await this.platform.secrets.get(twin.id) : null
      if (secret) await this.saveSecret(keeper.id, secret)
      await this.moveCloudAccess(twin, keeper)
      await this.platform.secrets.remove(twin.id)
      setUsage(keeper.id, (u) => ({ ...u, spend: { ...s.usage[twin.id]?.spend, ...u.spend } }), emptyUsage())
      removeAccount(twin.id)
      store.set((st) => ({ secrets: { ...st.secrets, [twin.id]: false } }))
    }
  }

  private async moveCloudAccess(twin: Account, keeper: Account) {
    const s = store.get()
    const [from, to] = [routineSecret(twin.id), routineSecret(keeper.id)]
    const token = s.secrets[from] && !s.secrets[to] ? await this.platform.secrets.get(from) : null
    if (token) {
      await this.platform.secrets.set(to, token)
      store.set((st) => ({ secrets: { ...st.secrets, [to]: true } }))
    }
    if (twin.cloud && !keeper.cloud) upsertAccount({ ...store.get().accounts.find((a) => a.id === keeper.id)!, cloud: twin.cloud })
    await this.platform.secrets.remove(from)
    store.set((st) => ({ secrets: { ...st.secrets, [from]: false } }))
  }

  async probeLimits(only?: string): Promise<void> {
    const { local, codex } = this.platform
    const s = store.get()
    for (const a of s.accounts) {
      if ((only && a.id !== only) || !a.enabled || a.deletedAt || !usableHere(a, s.secrets, s.deviceId)) continue
      if (a.kind === 'chatgpt' && codex) {
        const snapshot = await codex.limits(a.id).catch(() => undefined)
        if (snapshot) setUsage(a.id, (u) => applyUsageSnapshot(u, snapshot, Date.now()), emptyUsage())
        else if (snapshot === null) setUsage(a.id, (u) => ({ ...u, error: 'login', checkedAt: Date.now() }), emptyUsage())
      }
      if (a.kind !== 'subscription' || !local || s.localStatus?.state !== 'ready') continue
      const secret = a.existingLogin ? null : await this.platform.secrets.get(a.id)
      if (!a.existingLogin && !secret) continue
      const snapshot = await local.probe('subscription', secret).catch(() => null)
      if (snapshot) setUsage(a.id, (u) => applyUsageSnapshot(u, snapshot, Date.now()), emptyUsage())
    }
  }

  private async refreshSecrets() {
    const has = (key: string) => this.platform.secrets.get(key).then((v) => v !== null, () => false)
    const keys = [GITHUB_SECRET, ...store.get().accounts.flatMap((a) => [a.id, routineSecret(a.id)])]
    const entries = await Promise.all(keys.map(async (key) => [key, await has(key)] as const))
    store.set({ secrets: Object.fromEntries(entries) })
  }

  async saveSecret(accountId: string, value: string): Promise<void> {
    const secret = value.trim()
    await this.platform.secrets.set(accountId, secret)
    store.set((s) => ({ secrets: { ...s.secrets, [accountId]: true } }))
    setUsage(accountId, (u) => ({ ...u, error: null }), emptyUsage())
    const print = await fingerprint(secret)
    const account = store.get().accounts.find((a) => a.id === accountId)
    if (account && account.fingerprint !== print) upsertAccount({ ...account, fingerprint: print })
  }

  async refreshConnectors(): Promise<void> {
    const pc = this.platform.pc
    if (!pc) return
    const found = await pc.claudeConnectors()
    const current = store.get().connectors
    const known = new Map(current.map((c) => [c.id, c.enabled]))
    store.set({ connectors: [...current.filter((c) => c.source === 'ensemble'), ...found.map((c) => ({ ...c, enabled: known.get(c.id) ?? c.enabled }))] })
  }

  async openOutput(output: Output): Promise<'opened' | 'saved' | 'elsewhere'> {
    const { where } = output
    if (where.type === 'local') {
      if (where.device !== store.get().deviceId || !this.platform.pc) return 'elsewhere'
      await this.platform.pc.openPath(where.path)
      return 'opened'
    }
    const repo = this.repo
    if (!repo) throw new Error(this.text('noCloud'))
    const bytes = await repo.gh.fileBytes(where.path, repo.branch)
    if (!bytes) return 'elsewhere'
    const path = await this.platform.saveFile(output.name, bytes)
    return this.platform.kind === 'desktop' && path ? 'opened' : 'saved'
  }

  async importClaudeMemory(): Promise<number> {
    const text = await this.platform.pc?.claudeMemory()
    if (!text?.trim()) return 0
    const docs = importSections(store.get().memory, text)
    for (const [path, content] of Object.entries(docs)) setMemoryDoc(path, content)
    return Object.keys(docs).length
  }

  exportData(): Uint8Array {
    const data = snapshot()
    delete data.dirty
    delete data.synced
    delete data.cloudSeen
    return new TextEncoder().encode(JSON.stringify(data, null, 2))
  }

  async resetAll(): Promise<void> {
    this.stop()
    await this.platform.background?.(null).catch(() => undefined)
    for (const key of Object.keys(store.get().secrets)) await this.platform.secrets.remove(key)
    await clearPersisted()
  }

  finishOnboarding(): void {
    patchSettings({ onboarded: true })
    this.ensureBuiltins()
  }

  private ensureBuiltins() {
    const s = store.get()
    for (const r of builtinRoutines(Date.now(), { brief: this.text('brief'), checkin: this.text('checkin') })) if (!s.routines[r.id]) upsertRoutine(r)
  }

  private migrate() {
    const done = new Set(store.get().migrations)
    const run = (id: string, fn: () => void) => {
      if (done.has(id)) return
      fn()
      store.set((s) => ({ migrations: [...s.migrations, id] }))
    }
    run('repo-routines', () => {
      const defaults = builtinRoutines(0, { brief: '', checkin: '' })
      for (const r of Object.values(store.get().routines)) {
        const { deploymentId, deployed, ...rest } = r as typeof r & { deploymentId?: string; deployed?: unknown }
        const stale = deploymentId !== undefined || deployed !== undefined
        const builtinCloud = !!r.builtin && r.runOn === 'cloud'
        const untouchedCheckin = r.builtin === 'checkin' && r.enabled && JSON.stringify(r.schedule) === JSON.stringify(defaults.find((d) => d.id === 'checkin')?.schedule)
        if (!stale && !builtinCloud && !untouchedCheckin) continue
        upsertRoutine({ ...rest, runOn: builtinCloud ? 'auto' : r.runOn, enabled: untouchedCheckin ? false : r.enabled })
      }
    })
  }
}
