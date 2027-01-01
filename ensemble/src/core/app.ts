import type { BackgroundConfig, BackgroundReport, LoginRef, PhoneLink, PhoneProblem, Platform } from '../platform/types'
import { Runner, type RunnerText } from './runner'
import { around, availability, cloudReady, DEFAULT_CLOUD_STARTS, GITHUB_SECRET, loginRef, newAccount, onlyOn, pcOnline, renewals, routineSecret, sameLogin, usableHere } from './accounts'
import { amendAccount, heartbeat, openJob, patchRoutine, patchSettings, removeAccount, setMemoryDoc, setUsage, upsertAccount, upsertRoutine, upsertThread } from './actions'
import { builtinRoutines, MAIN_THREAD, mainThread } from './defaults'
import type { Account, Attachment, Builtin, Effort, NotifyKind, Output } from './types'
import { Files, fileUse } from './files'
import { fingerprint, uid } from './ids'
import { accepted, addCloudStart, applyUsageSnapshot, emptyUsage } from './limits'
import { importSections, renderForPrompt } from './memory'
import { clearPersisted, loadPersisted, persistChanges, snapshot } from './persist'
import { markDays, putPlan } from './plan/actions'
import { reminder, reminderDue, type ReminderText } from './plan/remind'
import { closeDays } from './plan/streak'
import { studyChanges, type Stage } from './plan/study'
import { builtinPrompt, probePrompt, systemPrompt } from './prompts'
import { checkinNews } from './rounds'
import { previousRun } from './schedule'
import { store, type State, type SyncProblem } from './store'
import { dayKey, inQuietHours, utcDay } from './time'
import { createGitHub, GitHubError } from './github/api'
import { checkRepo, installCloudFiles } from './github/setup'
import { RepoSync } from './github/sync'
import { allDocKeys, isProgress } from './sync/docs'
import { storeHost } from './sync/host'
import { LOOK_MS, Material } from './learn/material'
import { CloudEngine } from './cloud/engine'
import { gearFor } from './cloud/gear'
import { ROUTINE_ID } from './cloud/fire'
import { CloudHub, type CloudTest } from './cloud/hub'
import { LocalEngine } from './local/adapter'
import { pairingCode, type Pairing } from './pairing'
import { EVERY_MS, FEED_IDS, Feeds, type Access } from './school/feeds'
import type { ClaudeSetup, SetupFile } from './setupFile'

const TICK_MS = 30_000
const CHECK_MS = 5_000
const PULL_MS = 20_000
const BUSY_PULL_MS = 5_000
const PUSH_MS = 30_000
const URGENT_MS = 1_500
const LEARNING_MS = 90_000
const BEAT_MS = 2 * 60_000
const BACKOFF_MAX_MS = 5 * 60_000
const PROBE_MS = 10 * 60_000
const CATCH_UP_MS = 24 * 3_600_000
const BACKGROUND_MS = 3_000
const PLAN_MS = 300
const NAMED = 3

type LoginText = 'loginSoon' | 'loginSoonBody' | 'loginEnded' | 'loginEndedBody'
type MaterialText = 'newMaterial' | 'more'
export type AppText = (key: 'mainThread' | Builtin | 'noCloud' | 'subscription' | 'reply' | 'planOpen' | 'planStart' | `study-${Stage}` | LoginText | MaterialText | RunnerText, vars?: Record<string, string>) => string

export interface SetupResult {
  accounts: number
  cloud: number
  problem: SyncProblem | null
}

const urgent = (key: string) => key.startsWith('/relay/')
const identity = (l: LoginRef) => ({ email: l.email, org: l.org ?? undefined })
const subscriptions = () => store.get().accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt)
// Beim Zusammenführen bleibt das älteste Konto. Das soll das sein, das die E-Mail zuerst hatte.
const named = (a: Account, l: LoginRef): Account => ({ ...a, ...identity(l), createdAt: a.email ? a.createdAt : Date.now() })
const watched = () => document.visibilityState === 'visible' && document.hasFocus()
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
  readonly files: Files
  readonly feeds: Feeds
  readonly material: Material
  runner!: Runner
  hub!: CloudHub
  private repo: RepoSync | null = null
  private repoKey: string | null = null
  private timers: ReturnType<typeof setInterval>[] = []
  private stopPersist: (() => void) | null = null
  private stopWatch: (() => void) | null = null
  private readonly left = () => {
    if (document.visibilityState === 'hidden') this.flush()
  }
  private syncing: Promise<void> | null = null
  private syncingRepo: RepoSync | null = null
  private starting = new Set<string>()
  private pulledAt = 0
  private pushedAt = 0
  private pushSoon = false
  private answeredAt = 0
  private soonTimer: ReturnType<typeof setTimeout> | null = null
  private backgroundTimer: ReturnType<typeof setTimeout> | null = null
  private backgroundKey: string | null = null
  private planTimer: ReturnType<typeof setTimeout> | null = null
  private live = false
  private failures = 0
  private backoffUntil = 0
  private beatAt = 0
  private expiredDay = ''
  private installed = false
  private checking: Promise<unknown> = Promise.resolve()
  private signingIn = false
  private reminded = new Set<string>()

  constructor(
    readonly platform: Platform,
    private text: AppText,
  ) {
    this.files = new Files(platform.files, () => this.repo)
    this.feeds = new Feeds({ platform, claim: (key, at) => this.claim(key, at) })
    this.material = new Material({
      teams: platform.teams,
      files: this.files,
      news: (subject, files) => {
        const names = files.slice(0, NAMED).map((f) => f.name).join(', ')
        const body = files.length > NAMED ? this.text('more', { names, n: String(files.length - NAMED) }) : names
        this.notify('material', this.text('newMaterial', { subject: subject.name }), body, `learn-${subject.id}`)
      },
    })
  }

  async start(): Promise<void> {
    await loadPersisted()
    const now = Date.now()
    const s = store.get()
    store.set({ deviceId: s.deviceId || uid('dev') })
    if (!s.threads[MAIN_THREAD]) upsertThread(mainThread(now, this.text('mainThread')))
    this.migrate()
    if (s.settings.onboarded) this.ensureBuiltins()
    this.retryCloud(Object.keys(s.usage))
    await this.refreshSecrets()
    this.stopPersist = persistChanges()
    await this.openRepo()

    const { local, pc } = this.platform
    if (local) {
      store.set({ localStatus: await local.status() })
      local.onStatus((localStatus) => store.set({ localStatus }))
    }
    await this.refreshLogins(false)
    this.hub = new CloudHub({
      repo: () => this.repo,
      fetch: this.platform.fetch,
      token: (id) => this.platform.secrets.get(routineSecret(id)),
      apply: {
        started: (job, at) => this.runner.cloudStarted(job, at),
        step: (job, step, running) => this.runner.cloudStep(job, step, running),
        tool: (job, tool) => this.runner.cloudTool(job, tool),
        output: (job, file) => this.runner.cloudOutput(job, file),
        result: (job, result, info) => this.runner.cloudResult(job, result, info),
        settled: (jobId, run, status, late) => this.runner.cloudSettled(jobId, run, status, late),
        lost: (jobId, run, why) => this.runner.cloudLost(jobId, run, why),
        takeOver: (job, run, why) => this.runner.cloudTakeOver(job, this.hub.url(run), why),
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
      engines: { local: localEngine, cloud: new CloudEngine(this.hub, () => store.get().settings.cloudOpenMin) },
      platform: this.platform.kind,
      secret: (id) => this.platform.secrets.get(id),
      notify: (kind, title, body, tag) => this.notify(kind, title, body, tag),
      text: this.text,
      memory: () => renderForPrompt(store.get().memory),
      place: (text, engine) => this.files.place(text, engine),
      material: this.material.here ? (input) => this.material.answer(input) : undefined,
      recheck: () => this.refreshLogins(),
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
    if (local) this.every(PROBE_MS, () => void this.checkLogins())
    this.stopWatch = store.subscribe((next, prev) => {
      if (next.dirty !== prev.dirty && next.dirty.some(urgent)) this.soon()
      if (next.reviews !== prev.reviews) this.answeredAt = Date.now()
      if (next.plan !== prev.plan || next.feeds !== prev.feeds || next.settings.planStudy !== prev.settings.planStudy) this.planSoon()
      const inputs = next.repo !== prev.repo || next.secrets !== prev.secrets || next.accounts !== prev.accounts || next.settings !== prev.settings || next.memory !== prev.memory
      if (inputs || next.deviceId !== prev.deviceId || seenCount(next) !== seenCount(prev)) this.backgroundSoon()
    })
    this.platform.onResume(() => {
      this.tick()
      void this.sync()
      void this.refreshLogins()
      void this.configureBackground(true)
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.left)
    this.platform.onQuit?.(() => this.quit())
    void this.configureBackground(true)
    this.tick()
    void this.sync()
    void this.checkLogins()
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
    if (this.planTimer) clearTimeout(this.planTimer)
    this.planTimer = null
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.left)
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
    this.keepPlan(now)
    if (!this.unread()) {
      void this.feeds.refresh(EVERY_MS)
      void this.material.refresh(LOOK_MS)
    }
    this.remind(now)
    this.remindPlan(now)
    this.runner.tick()
  }

  private unread(): boolean {
    return !!this.repo && !this.pulledAt && store.get().syncStatus !== 'error'
  }

  private keepPlan(now: number) {
    const s = store.get()
    markDays(closeDays(s, now, this.repo ? this.pulledAt : s.repo ? 0 : now))
    if (this.unread()) return
    putPlan(studyChanges(s, now, s.settings.planStudy, (stage, subject) => this.text(`study-${stage}`, { subject })))
  }

  private planSoon() {
    if (this.planTimer || !this.live) return
    this.planTimer = setTimeout(() => {
      this.planTimer = null
      this.keepPlan(Date.now())
    }, PLAN_MS)
  }

  private async runDueRoutines(now: number) {
    const s = store.get()
    const desktop = this.platform.kind === 'desktop'
    if (s.settings.pauseAll || (!desktop && (!this.repo || pcOnline(s.devices, now)))) return
    for (const r of Object.values(s.routines)) {
      if (!r.enabled || r.deletedAt || this.starting.has(r.id) || (!desktop && r.runOn === 'pc')) continue
      const due = previousRun(r.schedule, now)
      if (due === null || due <= Math.max(r.lastRunAt ?? 0, r.createdAt, r.updatedAt) || now - due > CATCH_UP_MS) continue
      if (r.builtin === 'checkin' && s.settings.thrifty && !checkinNews(s, r.schedule, now).length) {
        patchRoutine(r.id, { lastRunAt: due })
        continue
      }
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
      subscriptions().some((a) => availability(a, s.usage[a.id], 'local', now, usableHere(a, s)).ok)
    )
  }

  private beat(now: number) {
    const s = store.get()
    const free = this.freeHere(now)
    if (s.devices[s.deviceId]?.freeSubscription === free && now - this.beatAt < BEAT_MS) return
    this.beatAt = now
    this.report(free)
  }

  private report(freeSubscription: boolean) {
    const { name, kind } = this.platform
    heartbeat({ id: store.get().deviceId, name, kind, seenAt: Date.now(), freeSubscription, version: __APP_VERSION__ })
  }

  private async quit(): Promise<void> {
    if (!this.runner) return
    await this.runner.handOver().catch(() => 0)
    this.report(false)
    if (this.repo) await this.push(this.repo).catch(() => undefined)
  }

  private async push(repo: RepoSync): Promise<void> {
    await this.files.upload([...fileUse(store.get(), Date.now()).shared.values()])
    await repo.push()
  }

  private remind(now: number) {
    const s = store.get()
    if (inQuietHours(s.settings.quietFrom, s.settings.quietTo, now)) return
    for (const { account, login } of renewals(s.accounts, s, now)) {
      const key = `${account.id}:${login.ended}:${dayKey(now)}`
      if (this.reminded.has(key)) continue
      this.reminded.add(key)
      const vars = { email: login.email }
      if (login.ended) this.notify('needs-you', this.text('loginEnded'), this.text('loginEndedBody', vars), `login-${account.id}`)
      else this.notify('needs-you', this.text('loginSoon'), this.text('loginSoonBody', vars), `login-${account.id}`)
    }
  }

  private remindPlan(now: number) {
    const s = store.get()
    const day = dayKey(now)
    if (this.platform.background || s.settings.reminded === day || !reminderDue(s.settings, now) || this.unread() || watched()) return
    patchSettings({ reminded: day })
    const note = reminder(s, now, this.planTexts())
    if (note) this.notify('plan', note.title, note.body, 'plan')
  }

  private planTexts(): ReminderText {
    const vars = { left: '{left}', n: '{n}' }
    return { open: this.text('planOpen', vars), start: this.text('planStart', vars) }
  }

  private notify(kind: NotifyKind, title: string, body: string, tag?: string) {
    const s = store.get().settings
    if (!s.notify[kind] || inQuietHours(s.quietFrom, s.quietTo, Date.now())) return
    if (watched()) return
    void this.platform.notify({ title, body, tag: kind === 'limit' ? kind : tag })
  }

  private syncDue(now: number): boolean {
    if (!this.repo || now < this.backoffUntil) return false
    const busy = Object.values(store.get().jobs).some((j) => openJob(j) && (j.engine === 'cloud' || j.target === 'pc'))
    if (now - this.pulledAt >= (busy ? BUSY_PULL_MS : PULL_MS)) return true
    return this.pushDue(now)
  }

  private pushDue(now: number): boolean {
    const { dirty } = store.get()
    if (!dirty.length || this.pushSoon) return dirty.length > 0
    return now - this.pushedAt >= PUSH_MS && (now - this.answeredAt >= LEARNING_MS || !dirty.every(isProgress))
  }

  hurry(): void {
    this.soon()
  }

  private flush(): void {
    if (!this.repo || !store.get().dirty.length) return
    this.pushSoon = true
    void this.sync()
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
      this.adoptLogin()
      await attempt(() => this.dedupeAccounts())
      if (!this.installed) await attempt(async () => (this.installed = (await installCloudFiles(repo.gh, repo), true)))
      if (this.pushDue(now)) {
        this.pushSoon = false
        await attempt(async () => {
          await this.push(repo)
          this.pushedAt = Date.now()
        })
      }
      await attempt(() => this.hub.collect())
      if (this.expiredDay !== utcDay(now))
        await attempt(async () => {
          await repo.expireClaims(now)
          await this.files.tidy(fileUse(store.get(), now), now)
          await this.hub.tidy(now)
          if (this.lackRights().length) await this.mayOpenPulls()
          this.expiredDay = utcDay(now)
        })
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
    this.pulledAt = 0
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
    this.expiredDay = ''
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
    const access = await Promise.all(FEED_IDS.map(async (id) => [id, await this.feeds.access(id)] as const))
    return pairingCode({ repo: s.repo.name, github, routines: await this.routineTokens(), ...(Object.fromEntries(access.filter(([, a]) => a)) as Pick<Pairing, 'untis' | 'calendar'>) })
  }

  async phoneLink(): Promise<PhoneLink | { problem: PhoneProblem } | null> {
    const { repo } = store.get()
    const token = repo ? await this.platform.secrets.get(GITHUB_SECRET) : null
    return repo && token && this.platform.phone ? this.platform.phone.link(repo.name, token) : null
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
      chatgpt: s.accounts.some((a) => a.kind === 'chatgpt' && cloudReady(a, {})) ? systemPrompt({ settings: s.settings, memory: renderForPrompt(s.memory), now: null, where: 'chatgpt' }) : undefined,
      prompts: { brief: builtinPrompt('brief', s.settings.name), checkin: builtinPrompt('checkin', s.settings.name), week: builtinPrompt('week', s.settings.name) },
      texts: { taskDone: this.text('taskDone', { title: '{title}' }), needsYou: this.text('needsYou'), needs: this.text('cloudNeedsSoon', { what: '{what}' }), reply: this.text('reply'), plan: this.planTexts() },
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
    for (const id of FEED_IDS) if (p[id]) await this.feeds.adopt(id, p[id] as Access)
    this.retryCloud(Object.keys(p.routines))
    return problem
  }

  private retryCloud(ids: string[]) {
    for (const id of ids) if (store.get().usage[id]?.cloudError === 'token') setUsage(id, (u) => ({ ...u, cloudError: null }), emptyUsage())
  }

  async importSetup(file: SetupFile): Promise<SetupResult> {
    const problem = file.github ? await this.connectRepo(file.github.repo, file.github.token) : null
    for (const c of file.claude) await this.importClaude(c)
    if (file.claude.some((c) => c.email || c.existingLogin) && store.get().localStatus?.state === 'missing') void this.platform.local?.install().catch(() => undefined)
    return { accounts: file.claude.length, cloud: file.claude.filter((c) => c.routine).length, problem }
  }

  private async importClaude(c: ClaudeSetup): Promise<void> {
    const s = store.get()
    const print = c.setupToken ? await fingerprint(c.setupToken) : null
    const pc = c.existingLogin ? s.logins.find((l) => l.source === 'pc') : undefined
    const who = c.email ? { email: c.email } : pc ? identity(pc) : {}
    const same = subscriptions().find(
      (a) => sameLogin(a, who) || (c.existingLogin && !a.email && a.existingLogin && a.device === s.deviceId) || (print !== null && a.fingerprint === print) || (!!c.routine && a.cloud?.routineId === c.routine.id),
    )
    const name = same ? (c.name ?? same.name) : this.freeName(c.name)
    const account = same ?? newAccount('subscription', name, s.accounts)
    if (c.setupToken) await this.platform.secrets.set(account.id, c.setupToken)
    if (c.routine) await this.platform.secrets.set(routineSecret(account.id), c.routine.token)
    upsertAccount({
      ...account,
      ...(sameLogin(account, who) ? {} : who),
      name,
      existingLogin: c.existingLogin || (account.existingLogin && !c.setupToken),
      device: c.existingLogin ? s.deviceId : account.device,
      share: c.share ?? account.share,
      weeklyReservePct: c.allowPct === undefined ? account.weeklyReservePct : 100 - c.allowPct,
    })
    if (c.setupToken) await this.saveSecret(account.id, c.setupToken)
    if (c.routine) await this.saveCloudAccess(account.id, c.routine.id, c.routine.token, c.routine.startsPerDay)
  }

  private freeName(wanted?: string): string {
    const taken = new Set(subscriptions().map((a) => a.name))
    const base = wanted ?? this.text('subscription')
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
    return name
  }

  refreshLogins(check = true): Promise<void> {
    const next = this.checking.then(() => this.readLogins(check))
    this.checking = next.catch(() => undefined)
    return next
  }

  private async readLogins(check: boolean): Promise<void> {
    const { local, codex } = this.platform
    const known = store.get()
    const [logins, chatgpt] = await Promise.all([local ? local.logins(check).catch(() => known.logins) : [], codex ? codex.signedIn().catch(() => known.chatgpt) : []])
    store.set({ logins, chatgpt })
    this.adoptLogin()
    if (!store.get().repo || this.pulledAt) await this.dedupeAccounts().catch(() => undefined)
    if (this.signingIn) return
    for (const l of logins) {
      const mine = store.get().accounts.filter((a) => a.kind === 'subscription' && sameLogin(a, l))
      if (l.source === 'ensemble' && mine.length && mine.every((a) => a.deletedAt)) await this.logout(l).catch(() => undefined)
    }
  }

  private adoptLogin() {
    const { logins, deviceId } = store.get()
    const pc = logins.find((l) => l.source === 'pc')
    if (pc) for (const a of subscriptions()) if (!a.email && a.existingLogin && a.device === deviceId) amendAccount(a.id, named(a, pc))
  }

  async checkLogins(): Promise<void> {
    await this.refreshLogins()
    await this.probeLimits()
  }

  async signIn(wanted: Account | null, email: string): Promise<Account> {
    this.signingIn = true
    const login = await this.platform.local!.login(email.trim() || wanted?.email || null).finally(() => (this.signingIn = false))
    const stored = subscriptions().find((a) => a.id === wanted?.id)
    const asked = stored && onlyOn(stored, store.get(), Date.now()) ? null : (stored ?? wanted)
    const fits = asked && (!asked.email || sameLogin(asked, login)) ? asked : null
    const known = stored && fits ? stored : subscriptions().find((a) => sameLogin(a, login))
    upsertAccount(named(known ?? fits ?? newAccount('subscription', this.freeName(), store.get().accounts), login))
    await this.refreshLogins()
    const account = subscriptions().find((a) => sameLogin(a, login))!
    setUsage(account.id, accepted, emptyUsage())
    this.runner.wake()
    void this.probeLimits(account.id)
    return account
  }

  async chatgptSignedIn(account: Account, email: string | null): Promise<void> {
    upsertAccount({ ...account, email: email ?? undefined })
    setUsage(account.id, accepted, emptyUsage())
    await this.refreshLogins()
    this.runner.wake()
    void this.probeLimits(account.id)
  }

  async signOut(accountId: string): Promise<void> {
    const who = subscriptions().filter((a) => a.id === accountId).map(loginRef)[0]
    if (who) await this.logout(who)
  }

  private async logout(who: LoginRef): Promise<void> {
    await this.platform.local?.logout(who)
    store.set((s) => ({ logins: s.logins.filter((l) => l.source === 'pc' || !sameLogin(l, who)) }))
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
    setUsage(accountId, (u) => ({ ...u, cloudError: null, cloudBlockedUntil: null, cloudCheckedAt: Date.now() }), emptyUsage())
    this.runner?.wake()
  }

  async removeCloudAccess(accountId: string): Promise<void> {
    const account = store.get().accounts.find((a) => a.id === accountId)
    await this.dropSecret(routineSecret(accountId))
    if (account?.cloud) upsertAccount({ ...account, cloud: undefined })
  }

  private async dropSecret(key: string) {
    await this.platform.secrets.remove(key)
    store.set((s) => ({ secrets: { ...s.secrets, [key]: false } }))
  }

  async testCloud(accountId: string): Promise<string | null> {
    const account = store.get().accounts.find((a) => a.id === accountId)
    if (!account || !this.repo || (account.kind !== 'chatgpt' && !account.cloud)) throw new Error(this.text('noCloud'))
    const now = Date.now()
    const job = { id: uid('probe'), kind: 'probe' as const, title: 'Test', prompt: probePrompt(), system: '', threadId: MAIN_THREAD, origin: store.get().deviceId, createdAt: now }
    const gear = gearFor('', { thrifty: store.get().settings.thrifty })
    const { url } = await this.hub.dispatch({ job, account, keepAliveMin: 0, fresh: true, gear })
    void this.sync()
    return url
  }

  cloudTest(accountId: string): CloudTest | null {
    return this.hub.testing(accountId)
  }

  private lackRights(): string[] {
    const { accounts, usage } = store.get()
    return accounts.map((a) => a.id).filter((id) => usage[id]?.cloudError === 'rights')
  }

  async mayOpenPulls(): Promise<boolean> {
    if (!this.repo) throw new Error(this.text('noCloud'))
    const ok = await this.repo.gh.mayOpenPulls(this.repo.branch)
    if (ok) for (const id of this.lackRights()) setUsage(id, (u) => ({ ...u, cloudError: null, cloudCheckedAt: Date.now() }), emptyUsage())
    return ok
  }

  private async dedupeAccounts() {
    const { devices, deviceId } = store.get()
    const behind = Object.values(devices).some((d) => d.id !== deviceId && d.kind === 'desktop' && !d.version && around(d, Date.now()))
    for (const { id } of store.get().accounts) {
      const s = store.get()
      const twin = s.accounts.find((a) => a.id === id)!
      if (twin.deletedAt ? !s.secrets[id] && !s.secrets[routineSecret(id)] : behind) continue
      const keeper = s.accounts
        .filter((a) => !a.deletedAt && ((!!a.fingerprint && a.fingerprint === twin.fingerprint) || (a.kind === 'subscription' && twin.kind === 'subscription' && sameLogin(a, twin))))
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]
      if (!keeper || keeper.id === id) continue
      const secret = s.secrets[id] ? await this.platform.secrets.get(id) : null
      if (secret && !s.secrets[keeper.id]) await this.saveSecret(keeper.id, secret)
      if (secret) await this.dropSecret(id)
      await this.moveCloudAccess(twin, keeper)
      if (twin.deletedAt) continue
      amendAccount(keeper.id, { email: keeper.email ?? twin.email, org: keeper.org ?? twin.org, enabled: keeper.enabled || twin.enabled })
      setUsage(keeper.id, (u) => ({ ...u, spend: { ...s.usage[id]?.spend, ...u.spend } }), emptyUsage())
      removeAccount(id)
    }
  }

  private async moveCloudAccess(twin: Account, keeper: Account) {
    const s = store.get()
    const [from, to] = [routineSecret(twin.id), routineSecret(keeper.id)]
    const cloud = keeper.cloud ?? (twin.deletedAt ? undefined : twin.cloud)
    const token = s.secrets[from] ? await this.platform.secrets.get(from) : null
    if (token && !s.secrets[to] && cloud && cloud.routineId === twin.cloud?.routineId) {
      await this.platform.secrets.set(to, token)
      store.set((st) => ({ secrets: { ...st.secrets, [to]: true } }))
    }
    if (cloud && !keeper.cloud) amendAccount(keeper.id, { cloud })
    if (token) await this.dropSecret(from)
  }

  async probeLimits(only?: string): Promise<void> {
    const { local, codex } = this.platform
    const s = store.get()
    for (const a of s.accounts) {
      if ((only && a.id !== only) || !a.enabled || a.deletedAt || !usableHere(a, s)) continue
      if (a.kind === 'chatgpt' && codex) {
        const snapshot = await codex.limits(a.id).catch(() => undefined)
        if (snapshot) setUsage(a.id, (u) => applyUsageSnapshot(u, snapshot, Date.now()), emptyUsage())
        else if (snapshot === null) store.set((st) => ({ chatgpt: st.chatgpt.filter((id) => id !== a.id) }))
      }
      if (a.kind !== 'subscription' || !local || s.localStatus?.state !== 'ready') continue
      const snapshot = await local.probe('subscription', await this.platform.secrets.get(a.id), loginRef(a)).catch(() => null)
      if (snapshot) setUsage(a.id, (u) => applyUsageSnapshot(u, snapshot, Date.now()), emptyUsage())
    }
  }

  private async refreshSecrets() {
    const has = (key: string) => this.platform.secrets.get(key).then((v) => v !== null, () => false)
    const keys = [GITHUB_SECRET, ...FEED_IDS, ...store.get().accounts.flatMap((a) => [a.id, routineSecret(a.id)])]
    const entries = await Promise.all(keys.map(async (key) => [key, await has(key)] as const))
    store.set({ secrets: Object.fromEntries(entries) })
  }

  async saveSecret(accountId: string, value: string): Promise<void> {
    const secret = value.trim()
    await this.platform.secrets.set(accountId, secret)
    store.set((s) => ({ secrets: { ...s.secrets, [accountId]: true } }))
    setUsage(accountId, accepted, emptyUsage())
    const print = await fingerprint(secret)
    const account = store.get().accounts.find((a) => a.id === accountId)
    if (account && account.fingerprint !== print) upsertAccount({ ...account, fingerprint: print })
    this.runner?.wake()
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

  async openFile(file: Attachment): Promise<'opened' | 'saved' | 'gone'> {
    const data = await this.files.bytes(file)
    if (!data) return 'gone'
    const path = await this.platform.files.path?.(file.id, file.name)
    if (path && this.platform.pc) {
      await this.platform.pc.openPath(path)
      return 'opened'
    }
    await this.platform.saveFile(file.name, data)
    return 'saved'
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
    const { secrets, logins, chatgpt } = store.get()
    for (const key of Object.keys(secrets)) await this.platform.secrets.remove(key)
    for (const l of logins) if (l.source === 'ensemble') await this.platform.local?.logout(l).catch(() => undefined)
    for (const id of chatgpt) await this.platform.codex?.forget(id).catch(() => undefined)
    await this.platform.files.remove(await this.platform.files.ids())
    await clearPersisted()
  }

  finishOnboarding(): void {
    patchSettings({ onboarded: true })
    this.ensureBuiltins()
  }

  private ensureBuiltins() {
    const s = store.get()
    for (const r of builtinRoutines(Date.now(), { brief: this.text('brief'), checkin: this.text('checkin'), week: this.text('week') })) if (!s.routines[r.id]) upsertRoutine(r)
  }

  private migrate() {
    const done = new Set(store.get().migrations)
    const run = (id: string, fn: () => void) => {
      if (done.has(id)) return
      fn()
      store.set((s) => ({ migrations: [...s.migrations, id] }))
    }
    run('repo-routines', () => {
      const defaults = builtinRoutines(0, { brief: '', checkin: '', week: '' })
      for (const r of Object.values(store.get().routines)) {
        const { deploymentId, deployed, ...rest } = r as typeof r & { deploymentId?: string; deployed?: unknown }
        const stale = deploymentId !== undefined || deployed !== undefined
        const builtinCloud = !!r.builtin && r.runOn === 'cloud'
        const untouchedCheckin = r.builtin === 'checkin' && r.enabled && JSON.stringify(r.schedule) === JSON.stringify(defaults.find((d) => d.id === 'checkin')?.schedule)
        if (!stale && !builtinCloud && !untouchedCheckin) continue
        upsertRoutine({ ...rest, runOn: builtinCloud ? 'auto' : r.runOn, enabled: untouchedCheckin ? false : r.enabled })
      }
    })
    run('task-effort', () => {
      const { effort } = store.get().settings as { effort?: Effort }
      if (effort && effort !== 'high') store.set((s) => ({ settings: { ...s.settings, taskEffort: effort } }))
    })
  }
}
