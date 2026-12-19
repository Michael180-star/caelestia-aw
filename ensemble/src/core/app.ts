import type { Platform } from '../platform/types'
import { Runner, type RunnerText } from './runner'
import { availability, usableHere } from './accounts'
import { addOutput, appendMessage, heartbeat, patchRoutine, patchSettings, removeAccount, setMemoryDoc, setUsage, upsertAccount, upsertRoutine, upsertThread } from './actions'
import { builtinRoutines, MAIN_THREAD, mainThread } from './defaults'
import type { NotifyKind, Output } from './types'
import { fingerprint, uid } from './ids'
import { addSpend, applyUsageSnapshot, emptyUsage } from './limits'
import { importSections, renderForPrompt } from './memory'
import { clearPersisted, loadPersisted, persistChanges, snapshot } from './persist'
import { previousRun } from './schedule'
import { store } from './store'
import { inQuietHours } from './time'
import { claim, cloudClient, isAuthError, memoryApi, type Client } from './cloud/client'
import { BETA_FILES, CloudEngine, sessionOutputs } from './cloud/engine'
import { finishedRuns, syncDeployment } from './cloud/routines'
import { ensureCloud } from './cloud/setup'
import { LocalEngine } from './local/adapter'
import { syncStore } from './sync/engine'
import { claimPath, memoryBinding, storeHost, syncBinding } from './sync/host'

const TICK_MS = 30_000
const SYNC_MS = 20_000
const PROBE_MS = 10 * 60_000
const CATCH_UP_MS = 24 * 3_600_000
const RUNS_WINDOW_MS = 7 * 86_400_000

export type AppText = (key: 'mainThread' | 'brief' | 'checkin' | 'noKey' | 'noCloud' | 'runNotStarted' | RunnerText, vars?: Record<string, string>) => string

export class Ensemble {
  runner!: Runner
  private timers: ReturnType<typeof setInterval>[] = []
  private stopPersist: (() => void) | null = null
  private syncing: Promise<void> | null = null
  private starting = new Set<string>()
  private agentSynced = -1
  private backgroundState = ''

  constructor(
    readonly platform: Platform,
    private text: AppText,
  ) {}

  async start(): Promise<void> {
    await loadPersisted()
    const now = Date.now()
    const s = store.get()
    store.set({ deviceId: s.deviceId || uid('dev'), runsCheckedAt: s.runsCheckedAt || now })
    if (!s.threads[MAIN_THREAD]) upsertThread(mainThread(now, this.text('mainThread')))
    if (s.settings.onboarded) this.ensureBuiltins()
    await this.refreshSecrets()
    this.stopPersist = persistChanges()

    const { local, pc } = this.platform
    if (local) {
      store.set({ localStatus: await local.status() })
      local.onStatus((localStatus) => store.set({ localStatus }))
    }
    const cloud = new CloudEngine({
      fetch: this.platform.fetch,
      ids: () => store.get().cloud,
      settings: () => store.get().settings,
      knownOutputs: () => this.knownOutputs(),
    })
    const localEngine = local
      ? new LocalEngine(local, {
          settings: () => store.get().settings,
          connectors: () => store.get().connectors,
          ready: () => store.get().localStatus?.state === 'ready',
        })
      : undefined
    this.runner = new Runner({
      engines: { local: localEngine, cloud },
      platform: this.platform.kind,
      secret: (id) => this.platform.secrets.get(id),
      notify: (kind, title, body, tag) => this.notify(kind, title, body, tag),
      text: this.text,
      memory: () => renderForPrompt(store.get().memory),
      claim: (key, at) => this.claim(key, at),
      dirs: pc ? { output: await pc.outputDir(), plugins: await pc.pluginsDir() } : undefined,
    })
    store.set({ ready: true })
    this.runner.recover()

    this.every(TICK_MS, () => this.tick())
    this.every(SYNC_MS, () => void this.sync())
    if (local) this.every(PROBE_MS, () => void this.probeLimits())
    this.platform.onResume(() => {
      this.tick()
      void this.sync()
    })
    this.tick()
    void this.sync()
    void this.probeLimits()
    void this.refreshConnectors()
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t)
    this.timers = []
    this.stopPersist?.()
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
    if (this.platform.kind !== 'desktop' || s.settings.pauseAll) return
    for (const r of Object.values(s.routines)) {
      if (!r.enabled || r.deletedAt || (r.runOn === 'cloud' && s.cloud) || this.starting.has(r.id)) continue
      const due = previousRun(r.schedule, now)
      if (due === null || due <= (r.lastRunAt ?? r.createdAt) || now - due > CATCH_UP_MS) continue
      this.starting.add(r.id)
      const mine = await this.claim(`routine-${r.id}-${due}`, due).catch(() => null)
      this.starting.delete(r.id)
      if (mine === null) continue
      if (mine) this.runner.runRoutine(r.id)
      else patchRoutine(r.id, { lastRunAt: due })
      if (r.schedule.type === 'once') patchRoutine(r.id, { enabled: false })
    }
  }

  private async claim(key: string, at: number): Promise<boolean> {
    const { cloud, deviceId } = store.get()
    const secret = cloud && (await this.platform.secrets.get(cloud.accountId))
    if (!cloud || !secret) return true
    return claim(cloudClient(secret, this.platform.fetch), cloud.syncStoreId, claimPath(key, at), deviceId)
  }

  private beat(now: number) {
    const s = store.get()
    const free =
      this.platform.kind === 'desktop' &&
      s.localStatus?.state === 'ready' &&
      s.accounts.some((a) => a.kind === 'subscription' && !a.deletedAt && availability(a, s.usage[a.id], 'local', now, usableHere(a, s.secrets, s.deviceId)).ok)
    heartbeat({ id: s.deviceId, name: this.platform.name, kind: this.platform.kind, seenAt: now, freeSubscription: free })
  }

  private notify(kind: NotifyKind, title: string, body: string, tag?: string) {
    const s = store.get().settings
    if (!s.notify[kind] || inQuietHours(s.quietFrom, s.quietTo, Date.now())) return
    if (document.visibilityState === 'visible' && document.hasFocus()) return
    void this.platform.notify({ title, body, tag: kind === 'limit' ? kind : tag })
  }

  sync(): Promise<void> {
    this.syncing ??= this.syncOnce().finally(() => (this.syncing = null))
    return this.syncing
  }

  private async syncOnce() {
    const ids = store.get().cloud
    const key = ids && (await this.platform.secrets.get(ids.accountId).catch(() => null))
    if (!ids || !key) return this.configureBackground(null)
    store.set({ syncStatus: 'syncing' })
    const client = cloudClient(key, this.platform.fetch)
    const api = memoryApi(client)
    const host = storeHost()
    const steps = [
      () => syncStore(api, host, syncBinding(ids.syncStoreId)),
      () => syncStore(api, host, memoryBinding(ids.memoryStoreId)),
      () => this.dedupeAccounts(),
      () => this.syncAgent(client),
      () => this.syncDeployments(client),
      () => this.collectRuns(client),
    ]
    let failure: unknown = null
    for (const step of steps) {
      try {
        await step()
      } catch (e) {
        failure ??= e
        if (isAuthError(e)) break
      }
    }
    store.set({ syncStatus: failure ? 'error' : 'idle' })
    if (isAuthError(failure)) setUsage(ids.accountId, (u) => ({ ...u, error: 'authentication_failed', checkedAt: Date.now() }), emptyUsage())
    this.runner.tick()
    await this.configureBackground(key)
  }

  private async configureBackground(key: string | null) {
    const { background } = this.platform
    if (!background) return
    const { routines, settings, runsCheckedAt } = store.get()
    const watched = Object.values(routines).filter((r) => r.runOn === 'cloud' && r.deploymentId && !r.deletedAt)
    const config = key
      ? {
          key,
          routines: Object.fromEntries(watched.map((r) => [r.deploymentId!, { title: r.title, notify: settings.notify[r.builtin === 'brief' ? 'brief' : 'checkin'] }])),
          quietFrom: settings.quietFrom,
          quietTo: settings.quietTo,
        }
      : null
    const state = JSON.stringify([config, Math.max(0, ...watched.map((r) => r.lastRunAt ?? 0))])
    if (state === this.backgroundState) return
    const sent = await background(config && { ...config, since: Math.max(runsCheckedAt, Date.now() - RUNS_WINDOW_MS) }).then(
      () => true,
      () => false,
    )
    if (sent) this.backgroundState = state
  }

  private knownOutputs(): Set<string> {
    return new Set(Object.values(store.get().outputs).flatMap((o) => (o.where.type === 'cloud' ? [o.where.fileId] : [])))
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
      await this.platform.secrets.remove(twin.id)
      setUsage(keeper.id, (u) => ({ ...u, spend: { ...s.usage[twin.id]?.spend, ...u.spend } }), emptyUsage())
      removeAccount(twin.id)
      store.set((st) => ({ secrets: { ...st.secrets, [twin.id]: false }, cloud: st.cloud?.accountId === twin.id ? { ...st.cloud, accountId: keeper.id } : st.cloud }))
    }
  }

  private async syncAgent(client: Client) {
    const { cloud, settings } = store.get()
    if (!cloud || settings.updatedAt === this.agentSynced) return
    store.set({ cloud: await ensureCloud(client, cloud.accountId, settings, cloud) })
    this.agentSynced = settings.updatedAt
  }

  private async syncDeployments(client: Client) {
    const { cloud, routines, settings } = store.get()
    if (!cloud) return
    for (const r of Object.values(routines)) {
      if (r.runOn !== 'cloud' && !r.deploymentId) continue
      const change = await syncDeployment(client, cloud, r.runOn === 'cloud' ? r : { ...r, deletedAt: r.deletedAt ?? Date.now() }, settings)
      if (change) patchRoutine(r.id, { deploymentId: change.deploymentId, deployed: change.deployed })
    }
  }

  private async collectRuns(client: Client) {
    const { cloud, routines, runsCheckedAt, deviceId } = store.get()
    const deployed = Object.values(routines).filter((r) => r.deploymentId)
    if (!cloud || !deployed.length) return
    const now = Date.now()
    const since = Math.max(runsCheckedAt, now - RUNS_WINDOW_MS)
    const { runs, oldestPending } = await finishedRuns(client, deployed, since, now)
    for (const run of runs) {
      const routine = routines[run.routineId]
      if (!(await claim(client, cloud.syncStoreId, claimPath(run.runId, run.createdAt), deviceId))) continue
      const seed = `run-${run.runId}`
      if (run.costUsd > 0) setUsage(cloud.accountId, (u) => addSpend(u, run.costUsd, now, deviceId), emptyUsage())
      if (run.sessionId) for (const output of await sessionOutputs(client, run.sessionId, this.knownOutputs())) addOutput(output)
      if (run.error !== null) appendMessage({ id: `msg-${seed}`, threadId: routine.threadId, role: 'event', kind: 'error', text: `${routine.title}: ${run.error || this.text('runNotStarted')}` })
      else this.runner.deliverRoutine({ routineId: routine.id, threadId: routine.threadId, seed }, run.text)
      patchRoutine(routine.id, routine.schedule.type === 'once' ? { lastRunAt: run.createdAt, enabled: false } : { lastRunAt: run.createdAt })
    }
    const latest = runs.at(-1)?.createdAt ?? since
    store.set({ runsCheckedAt: oldestPending !== null ? oldestPending - 1 : Math.max(since, latest) })
  }

  async probeLimits(): Promise<void> {
    const { local } = this.platform
    const s = store.get()
    if (!local || s.localStatus?.state !== 'ready') return
    for (const a of s.accounts) {
      if (a.kind !== 'subscription' || !a.enabled || a.deletedAt || !usableHere(a, s.secrets, s.deviceId)) continue
      const secret = a.existingLogin ? null : await this.platform.secrets.get(a.id)
      if (!a.existingLogin && !secret) continue
      const snapshot = await local.probe('subscription', secret).catch(() => null)
      if (snapshot) setUsage(a.id, (u) => applyUsageSnapshot(u, snapshot, Date.now()), emptyUsage())
    }
  }

  private async refreshSecrets() {
    const has = (id: string) => this.platform.secrets.get(id).then((v) => v !== null, () => false)
    const entries = await Promise.all(store.get().accounts.map(async (a) => [a.id, await has(a.id)] as const))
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

  async setupCloud(accountId: string): Promise<void> {
    const key = await this.platform.secrets.get(accountId)
    if (!key) throw new Error(this.text('noKey'))
    const first = !store.get().cloud
    const ids = await ensureCloud(cloudClient(key, this.platform.fetch), accountId, store.get().settings, store.get().cloud)
    store.set({ cloud: ids })
    this.agentSynced = store.get().settings.updatedAt
    if (first) for (const r of Object.values(store.get().routines)) if (r.builtin && r.runOn === 'pc') patchRoutine(r.id, { runOn: 'cloud' })
    await this.sync()
  }

  async openOutput(output: Output): Promise<'opened' | 'saved' | 'elsewhere'> {
    const { where } = output
    if (where.type === 'local') {
      if (where.device !== store.get().deviceId || !this.platform.pc) return 'elsewhere'
      await this.platform.pc.openPath(where.path)
      return 'opened'
    }
    const ids = store.get().cloud
    const key = ids && (await this.platform.secrets.get(ids.accountId))
    if (!key) throw new Error(this.text('noCloud'))
    const res = await cloudClient(key, this.platform.fetch).beta.files.download(where.fileId, { betas: [...BETA_FILES] })
    const path = await this.platform.saveFile(output.name, new Uint8Array(await res.arrayBuffer()))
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
    return new TextEncoder().encode(JSON.stringify(data, null, 2))
  }

  async resetAll(): Promise<void> {
    this.stop()
    await this.platform.background?.(null).catch(() => undefined)
    for (const a of store.get().accounts) await this.platform.secrets.remove(a.id)
    await clearPersisted()
  }

  finishOnboarding(): void {
    patchSettings({ onboarded: true })
    this.ensureBuiltins()
  }

  private ensureBuiltins() {
    const s = store.get()
    const runOn = s.cloud ? 'cloud' : 'pc'
    for (const r of builtinRoutines(Date.now(), runOn, { brief: this.text('brief'), checkin: this.text('checkin') })) if (!s.routines[r.id]) upsertRoutine(r)
  }
}
