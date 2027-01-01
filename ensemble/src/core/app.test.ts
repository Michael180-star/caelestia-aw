import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clear, createStore } from 'idb-keyval'
import { Ensemble, repoName, type AppText } from './app'
import { initialState, store } from './store'
import { paths } from './sync/docs'
import { builtinRoutines, defaultSettings } from './defaults'
import { FakeGitHub } from './github/fake'
import { RepoRefused } from './github/setup'
import { readPairing } from './pairing'
import { readSetupFile, type SetupFile } from './setupFile'
import { idbFiles } from '../platform/files'
import type { BackgroundConfig, BackgroundReport, ClaudeLogin, CodexBridge, LocalBridge, LocalRunRequest, LoginRef, PhoneBridge, Platform, TeamsBridge } from '../platform/types'
import type { Account, Device, PlanItem, Routine, Task, UsageSnapshot } from './types'
import { account, login, spend, usage } from './testkit'
import { spentToday } from './limits'
import { saveReview, saveSet } from './learn/actions'
import { readSet } from './learn/format'
import { addPlan, putPlan } from './plan/actions'
import { item, lesson, feed } from './plan/testkit'
import { entry, FakeUntis } from './school/fake'
import { builtinPrompt } from './prompts'
import { dayKey, utcDay } from './time'

const HOUR = 3_600_000
const now = new Date('2026-12-11T10:00:00').getTime()
const NAMES: Record<string, string> = { mainThread: 'Ensemble', brief: 'Morgen-Brief', checkin: 'Check-in' }
const text: AppText = (key) => NAMES[key] ?? key
const settings = { ...defaultSettings('de'), onboarded: true, notify: { 'needs-you': false, plan: false, done: false, brief: false, checkin: false, limit: false, material: false } }

interface Harness {
  fake?: FakeGitHub
  github?: typeof fetch
  secrets?: Record<string, string>
  fired?: { url: string; text: string; auth: string }[]
  saved?: [string, string][]
  onQuit?: (cb: () => Promise<void>) => void
}

function platform(h: Harness = {}): Platform {
  const secrets = h.secrets ?? {}
  const route: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('https://api.anthropic.com/')) {
      const headers = new Headers(init?.headers)
      h.fired?.push({ url, text: (JSON.parse(String(init?.body)) as { text: string }).text, auth: headers.get('authorization') ?? '' })
      return new Response(JSON.stringify({ claude_code_session_id: 'cse_1', claude_code_session_url: 'https://claude.ai/code/cse_1' }), { status: 200 })
    }
    const github = h.github ?? h.fake?.fetch
    if (!github) throw new Error('offline')
    return github(input, init)
  }
  return {
    kind: 'desktop',
    name: 'PC',
    fetch: route,
    files: idbFiles(filesDb),
    secrets: { get: async (k) => secrets[k] ?? null, set: async (k, v) => void (secrets[k] = v), remove: async (k) => void delete secrets[k] },
    notify: async () => undefined,
    openExternal: async () => undefined,
    saveFile: async (name, data) => (h.saved?.push([name, new TextDecoder().decode(data)]), null),
    onResume: () => () => undefined,
    onQuit: h.onQuit,
  }
}

class FakeClaude {
  started: LocalRunRequest[] = []
  asked: (string | null)[] = []
  probed: (string | null)[] = []
  answer: ClaudeLogin | null = null
  constructor(public list: ClaudeLogin[] = []) {}
  bridge = {
    status: async () => ({ binary: 'claude', version: '1', state: 'ready', progress: 1, error: null }),
    install: async () => ({ binary: 'claude', version: '1', state: 'ready', progress: 1, error: null }),
    onStatus: () => () => undefined,
    onEvent: () => () => undefined,
    onToolCall: () => () => undefined,
    start: async (req: LocalRunRequest) => (this.started.push(req), 'started'),
    probe: async (_kind: string, _secret: string | null, who: LoginRef | null) => (this.probed.push(who?.email ?? null), null),
    logins: async () => this.list,
    login: async (email: string | null) => {
      this.asked.push(email)
      const done = this.answer ?? login({ email: email ?? 'alex@example.test' })
      this.list = [...this.list.filter((l) => l.source === 'pc' || l.email !== done.email), done]
      return done
    },
    logout: async (who: LoginRef) => void (this.list = this.list.filter((l) => l.source === 'pc' || l.email !== who.email)),
  } as unknown as LocalBridge
}

const liveAccounts = () => store.get().accounts.filter((a) => !a.deletedAt)

function routine(id: string, over: Partial<Routine>): Routine {
  return { id, title: id, prompt: 'tu was', schedule: { type: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, runOn: 'pc', enabled: true, threadId: 'main', lastRunAt: null, createdAt: now - 2 * 24 * HOUR, updatedAt: now - 2 * 24 * HOUR, ...over }
}

function held(fake: FakeGitHub): { fetch: typeof fetch; release: () => void } {
  let release = () => undefined as void
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { fetch: async (input, init) => (await gate, fake.fetch(input, init)), release }
}

function linked(fake: FakeGitHub, secrets: Record<string, string> = {}): Record<string, string> {
  store.set({ repo: { name: fake.repo, branch: 'main' } })
  return { github: fake.token, ...secrets }
}

const filesDb = createStore('ensemble-files', 'files')
let app: Ensemble | null = null

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  await clear(createStore('ensemble', 'kv'))
  await clear(filesDb)
  store.set({ ...initialState(), settings }, true)
})

afterEach(() => {
  app?.stop()
  app = null
  vi.useRealTimers()
})

describe('app', () => {
  it('runs a due pc routine once, disables a fired one-off and skips slots older than a day', async () => {
    store.set({
      routines: {
        daily: routine('daily', {}),
        once: routine('once', { schedule: { type: 'once', at: now - HOUR } }),
        stale: routine('stale', { schedule: { type: 'once', at: now - 30 * HOUR } }),
      },
    })
    app = new Ensemble(platform(), text)
    await app.start()
    app.tick()
    await vi.waitFor(() => expect(Object.values(store.get().jobs).map((j) => j.routineId).sort()).toEqual(['daily', 'once']))
    expect(store.get().routines.once.enabled).toBe(false)
    expect(store.get().routines.stale.lastRunAt).toBeNull()
  })

  it('a check-in without news costs nothing, one with news runs', async () => {
    const schedule = { type: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] } as const
    const slot = new Date(now).setHours(9, 0, 0, 0)
    const checkin = routine('checkin', { builtin: 'checkin', schedule: { ...schedule, days: [...schedule.days] } })
    store.set({ routines: { checkin } })
    app = new Ensemble(platform(), text)
    await app.start()
    app.tick()
    await vi.waitFor(() => expect(store.get().routines.checkin.lastRunAt).toBe(slot))
    expect(store.get().jobs).toEqual({})

    addPlan({ title: 'Zahnarzt', day: dayKey(now), time: '23:00', fixed: true })
    store.set({ routines: { checkin } })
    app.tick()
    await vi.waitFor(() => expect(Object.values(store.get().jobs)).toMatchObject([{ routineId: 'checkin', prompt: expect.stringContaining('23:00: Zahnarzt') }]))

    store.set((s) => ({ jobs: {}, plan: {}, routines: { checkin }, settings: { ...s.settings, thrifty: false } }))
    app.tick()
    await vi.waitFor(() => expect(Object.values(store.get().jobs)).toMatchObject([{ routineId: 'checkin' }]))
  })

  it('a routine changed after its slot waits for the next one', async () => {
    store.set({
      routines: {
        retimed: routine('retimed', { schedule: { type: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, updatedAt: now - 10 * 60_000 }),
        untouched: routine('untouched', {}),
      },
    })
    app = new Ensemble(platform(), text)
    await app.start()
    app.tick()
    await vi.waitFor(() => expect(Object.values(store.get().jobs).map((j) => j.routineId)).toEqual(['untouched']))
    expect(store.get().routines.retimed.lastRunAt).toBeNull()
  })

  it('reads a repo name from a link or plain text', () => {
    expect(repoName(' https://github.com/alex/ensemble-daten.git/ ')).toBe('alex/ensemble-daten')
    expect(repoName('github.com/alex/ensemble-daten')).toBe('alex/ensemble-daten')
    expect(repoName('alex/ensemble-daten')).toBe('alex/ensemble-daten')
  })

  it('connects a private repo, installs the cloud files and pushes the local state', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const secrets: Record<string, string> = {}
    app = new Ensemble(platform({ fake, secrets }), text)
    await app.start()
    expect(store.get().syncStatus).toBe('off')
    expect(await app.connectRepo('https://github.com/alex/ensemble-daten', ` ${fake.token} `)).toBeNull()
    expect(store.get().repo).toEqual({ name: 'alex/ensemble-daten', branch: 'main' })
    expect(secrets.github).toBe(fake.token)
    expect(Object.keys(fake.files())).toEqual(expect.arrayContaining(['.ensemble/CLOUD.md', '.ensemble/cloud.mjs', '.ensemble/plan.mjs', '.ensemble/team.mjs', '.ensemble/tools.json', '.ensemble/VERSION', 'state/threads.json', 'state/settings.json', 'state/routines.json']))
    expect(fake.history()).toEqual(['ensemble: sync', 'ensemble: setup', 'test'])
    expect(store.get()).toMatchObject({ dirty: [], syncStatus: 'idle', syncError: null })
  })

  it('refuses a public repo and keeps neither the token nor the link', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    fake.isPrivate = false
    const secrets: Record<string, string> = {}
    app = new Ensemble(platform({ fake, secrets }), text)
    await app.start()
    await expect(app.connectRepo(fake.repo, fake.token)).rejects.toEqual(new RepoRefused('public'))
    expect(secrets).toEqual({})
    expect(store.get().repo).toBeNull()
  })

  it('picks up what another device wrote and reports a refused token', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const task: Task = { id: 't1', title: 'Steuer', goal: 'Belege sortieren', status: 'needs-you', threadId: 'main', steps: [], costUsd: 0, createdAt: now, updatedAt: now } as Task
    fake.write({ 'state/tasks/t1.json': JSON.stringify(task) })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    expect(store.get().tasks.t1).toMatchObject({ title: 'Steuer', status: 'needs-you' })
    fake.failures.push({ method: 'GET', path: /\/git\/ref/, status: 401, message: 'Bad credentials' })
    vi.setSystemTime(now + 60_000)
    await app.sync()
    expect(store.get()).toMatchObject({ syncStatus: 'error', syncError: 'token' })
  })

  it('a routine another device already claimed is skipped here', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const due = new Date('2026-12-11T09:00:00').getTime()
    fake.write({ [`claims/${utcDay(due)}/routine-daily-${due}.json`]: JSON.stringify({ device: 'phone', at: due }) })
    store.set({ routines: { daily: routine('daily', {}) } })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await vi.waitFor(() => expect(store.get().routines.daily.lastRunAt).toBe(due))
    expect(Object.values(store.get().jobs)).toHaveLength(0)
  })

  it('an account added again on a second device folds into the original one, cloud access included', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const cloud = { routineId: 'trig_new', startsPerDay: 5 }
    store.set({
      accounts: [account({ id: 'old', fingerprint: 'fp', createdAt: now - 9 * HOUR }), account({ id: 'new', fingerprint: 'fp', createdAt: now, cloud })],
      usage: { new: usage({ spend: { phone: spend('2026-12-11', 0.5) } }) },
    })
    const secrets = linked(fake, { new: 'sk-ant-oat-test', 'routine:new': 'sk-ant-oat-routine' })
    app = new Ensemble(platform({ fake, secrets }), text)
    await app.start()
    await app.sync()
    expect(store.get().accounts.find((a) => a.id === 'new')?.deletedAt).toBeTruthy()
    expect(store.get().accounts.find((a) => a.id === 'old')?.cloud).toEqual(cloud)
    expect(secrets).toEqual({ github: fake.token, old: 'sk-ant-oat-test', 'routine:old': 'sk-ant-oat-routine' })
    expect(store.get().secrets).toMatchObject({ old: true, new: false, 'routine:old': true, 'routine:new': false })
    expect(spentToday(store.get().usage.old, now)).toBe(0.5)
  })

  it('saves cloud access for a subscription and a test fires its routine with the job in the repo', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const fired: Harness['fired'] = []
    store.set({ accounts: [account({ id: 'pro' })] })
    const secrets = linked(fake)
    app = new Ensemble(platform({ fake, secrets, fired }), text)
    await app.start()
    await expect(app.saveCloudAccess('pro', 'trig bad', 'tok')).rejects.toThrow()
    await app.saveCloudAccess('pro', ' trig_01ABC ', ' sk-ant-oat-routine ')
    expect(store.get().accounts[0].cloud).toEqual({ routineId: 'trig_01ABC', startsPerDay: 5, testedAt: undefined })
    expect(secrets['routine:pro']).toBe('sk-ant-oat-routine')
    expect(await app.testCloud('pro')).toBe('https://claude.ai/code/cse_1')
    expect(fired).toMatchObject([{ url: 'https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire', auth: 'Bearer sk-ant-oat-routine' }])
    const run = /lauf=(\S+)/.exec(fired[0].text)![1]
    const jobs = Object.keys(fake.files()).filter((p) => p.startsWith(`cloud/inbox/${run}/`))
    expect(jobs).toHaveLength(1)
    expect(JSON.parse(fake.files()[jobs[0]])).toMatchObject({ kind: 'probe', run })
  })

  it('tests ChatGPT with a pull request, and its answer makes the account ready', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    store.set({ accounts: [account({ id: 'gpt', kind: 'chatgpt' })], usage: { gpt: usage({ cloudBlockedUntil: now + HOUR }) } })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    expect(await app.testCloud('gpt')).toBe('https://github.com/alex/ensemble-daten/pull/1')
    expect(app.cloudTest('gpt')).toEqual({ since: now, url: 'https://github.com/alex/ensemble-daten/pull/1', started: false })
    expect(fake.pulls[0]).toMatchObject({ state: 'open', title: 'Ensemble: Test' })
    fake.answer(1, 'ENSEMBLE-ANTWORT FERTIG\nBereit')
    vi.setSystemTime(now + 60_000)
    await app.sync()
    expect(store.get().accounts[0].cloud).toEqual({ testedAt: now })
    expect(store.get().usage.gpt.cloudBlockedUntil).toBeNull()
    expect(app.cloudTest('gpt')).toBeNull()
    expect(fake.pulls[0].state).toBe('closed')
  })

  it('notices that the GitHub token may open pull requests by now, on its own once a day and when asked', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    fake.pullRights = false
    store.set({ accounts: [account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: 1 } })] })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    await expect(app.testCloud('gpt')).rejects.toThrow()
    expect(store.get().usage.gpt.cloudError).toBe('rights')
    expect(await app.mayOpenPulls()).toBe(false)
    expect(store.get().usage.gpt.cloudError).toBe('rights')
    fake.pullRights = true
    expect(await app.mayOpenPulls()).toBe(true)
    expect(store.get().usage.gpt.cloudError).toBeNull()
    store.set({ usage: { gpt: usage({ cloudError: 'rights' }) } })
    vi.setSystemTime(now + 24 * HOUR)
    await app.sync()
    expect(store.get().usage.gpt.cloudError).toBeNull()
    expect(fake.pulls).toHaveLength(0)
  })

  it('a new token with the missing right frees ChatGPT at once', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    fake.pullRights = false
    store.set({ accounts: [account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: 1 } })], usage: { gpt: usage({ cloudError: 'rights' }) } })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    expect(store.get().usage.gpt.cloudError).toBe('rights')
    fake.pullRights = true
    await app.connectRepo(fake.repo, fake.token)
    expect(store.get().usage.gpt.cloudError).toBeNull()
  })

  it('once a day it clears away orders nobody waits for any more', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const old = `ensemble/chatgpt-gpt-${(now - 48 * HOUR).toString(36)}0123456789`
    fake.write({ 'auftraege/alt.md': 'alt' }, old)
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    expect([...fake.refs.keys()]).toEqual(['main'])
  })

  it('opens a file the cloud left in the repo', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten', 'files/j1/bericht.md': '# Bericht' })
    const saved: [string, string][] = []
    app = new Ensemble(platform({ fake, secrets: linked(fake), saved }), text)
    await app.start()
    const result = await app.openOutput({ id: 'o1', name: 'bericht.md', kind: 'document', where: { type: 'repo', path: 'files/j1/bericht.md' }, createdAt: now, updatedAt: now })
    expect(result).toBe('saved')
    expect(saved).toEqual([['bericht.md', '# Bericht']])
  })

  it('tells the other devices it is gone when the PC quits', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    let quit: (() => Promise<void>) | null = null
    app = new Ensemble(platform({ fake, secrets: linked(fake), onQuit: (cb) => (quit = cb) }), text)
    await app.start()
    await app.sync()
    await quit!()
    const id = store.get().deviceId
    expect(JSON.parse(fake.files()[`state/devices/${id}.json`])).toMatchObject({ id, freeSubscription: false, seenAt: now })
  })

  it('a stopped app leaves the state alone while its last sync finishes', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const gate = held(fake)
    app = new Ensemble(platform({ github: gate.fetch, secrets: linked(fake) }), text)
    await app.start()
    app.stop()
    const { dirty, synced } = store.get()
    gate.release()
    await app.sync()
    expect(store.get()).toMatchObject({ dirty, synced })
    expect(Object.keys(fake.files())).toEqual(['README.md'])
  })

  it('connecting another repo while a sync still runs puts everything into the new one', async () => {
    const old = new FakeGitHub({ 'README.md': 'Alt' }, 'alex/alt')
    const fresh = new FakeGitHub({ 'README.md': 'Daten' })
    const gate = held(old)
    const github: typeof fetch = (input, init) => (String(input).includes(`/repos/${old.repo}/`) ? gate.fetch(input, init) : fresh.fetch(input, init))
    app = new Ensemble(platform({ github, secrets: linked(old) }), text)
    await app.start()
    const unwatch = store.subscribe((s) => s.repo?.name === fresh.repo && gate.release())
    expect(await app.connectRepo(fresh.repo, fresh.token)).toBeNull()
    unwatch()
    const id = store.get().deviceId
    expect(Object.keys(fresh.files())).toContain(`state/devices/${id}.json`)
    expect(Object.keys(old.files()).filter((p) => p.startsWith('state/'))).toEqual([])
  })

  it('migrates old routines once: no deployment fields, builtins run anywhere, an untouched check-in goes quiet', async () => {
    const [brief, checkin] = builtinRoutines(now - HOUR, { brief: 'Morgen-Brief', checkin: 'Check-in', week: 'Wochenplanung' })
    const old = { ...brief, runOn: 'cloud', deploymentId: 'dep_1', deployed: 'hash' } as Routine
    store.set({ routines: { brief: old, checkin: { ...checkin, enabled: true }, own: routine('own', { runOn: 'cloud' }) } })
    app = new Ensemble(platform(), text)
    await app.start()
    const { routines, migrations } = store.get()
    expect(routines.brief).not.toHaveProperty('deploymentId')
    expect(routines.brief).not.toHaveProperty('deployed')
    expect(routines.brief.runOn).toBe('auto')
    expect(routines.checkin.enabled).toBe(false)
    expect(routines.own.runOn).toBe('cloud')
    expect(migrations).toEqual(['repo-routines', 'task-effort'])
  })

  it.each([
    ['max', 'max'],
    ['low', 'low'],
    ['high', 'medium'],
    [undefined, 'medium'],
  ])('a thinking level of %s chosen in an older version becomes %s', async (effort, taskEffort) => {
    store.set((s) => ({ settings: { ...s.settings, ...(effort ? { effort } : {}), updatedAt: 5 } }))
    app = new Ensemble(platform(), text)
    await app.start()
    expect(store.get().settings).toMatchObject({ taskEffort, updatedAt: 5 })
  })
})

describe('the plan looks after itself', () => {
  const PAST = '2026-12-09'

  it('closes past days on this device alone when there is no repo', async () => {
    store.set({ plan: { a: item({ id: 'a', title: 'offen', day: PAST }), b: item({ id: 'b', title: 'erledigt', day: '2026-12-10', doneAt: now - 14 * HOUR }) } })
    app = new Ensemble(platform(), text)
    await app.start()
    expect(store.get().streak).toEqual({ [PAST]: 'missed', '2026-12-10': 'kept' })
  })

  it('with a repo a day is only missed once the other devices had their say', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const { fetch, release } = held(fake)
    store.set({ plan: { a: item({ id: 'a', title: 'offen', day: PAST }) } })
    app = new Ensemble(platform({ github: fetch, secrets: linked(fake) }), text)
    await app.start()
    expect(store.get().streak).toEqual({})
    release()
    await app.sync()
    app.tick()
    expect(store.get().streak).toEqual({ [PAST]: 'missed' })
  })

  it('puts study blocks before a test, unless that is switched off', async () => {
    const exam = item({ id: 'exam', title: 'Mathe-Test', day: '2026-12-15', kind: 'test' })
    store.set({ plan: { exam }, settings: { ...settings, planStudy: false } })
    app = new Ensemble(platform(), text)
    await app.start()
    expect(Object.keys(store.get().plan)).toEqual(['exam'])
    store.set({ settings })
    app.tick()
    expect(Object.values(store.get().plan).filter((i) => i.kind === 'study').map((i) => [i.day, i.title])).toEqual([['2026-12-12', 'study-overview'], ['2026-12-13', 'study-practice'], ['2026-12-14', 'study-review']])
    expect(store.get().dirty).toContain('/plan/2026-12.json')
  })

  it('brings a weekly planning routine that waits to be switched on', async () => {
    app = new Ensemble(platform(), text)
    await app.start()
    expect(store.get().routines.week).toMatchObject({ builtin: 'week', enabled: false, schedule: { type: 'daily', time: '18:00', days: [0] }, prompt: builtinPrompt('week', '') })
    app.runner.runRoutine('week')
    expect(Object.values(store.get().jobs)).toMatchObject([{ kind: 'routine', routineId: 'week', prompt: builtinPrompt('week', '') }])
  })

  it('a test entered now gets its study blocks right away, without waiting for the next round', async () => {
    app = new Ensemble(platform(), text)
    await app.start()
    putPlan([item({ id: 'exam', title: 'Mathe-Test', day: '2026-12-15', kind: 'test' })])
    await vi.waitFor(() => expect(Object.values(store.get().plan).filter((i) => i.kind === 'study')).toHaveLength(3))
  })

  it('a test another device brings along gets no second set', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const exam = item({ id: 'exam', title: 'Mathe-Test', day: '2026-12-15', kind: 'test' })
    const block = item({ id: 'study-exam-1', title: 'Mathe: Üben', day: '2026-12-13', kind: 'study', by: 'auto', exam: 'exam', examDay: '2026-12-15', deletedAt: now - HOUR })
    fake.write({ 'state/plan/2026-12.json': JSON.stringify([exam, block]) })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    app.tick()
    expect(Object.keys(store.get().plan).sort()).toEqual(['exam', 'study-exam-1'])
  })
})

describe('files and photos', () => {
  const photo = new Uint8Array([255, 216, 0, 1])
  const messages = (fake: FakeGitHub) => Object.entries(fake.files()).filter(([path, body]) => path.startsWith('state/messages/') && body.includes('Schau'))

  async function sent(fake: FakeGitHub, over: Harness = {}) {
    app = new Ensemble(platform({ fake, secrets: linked(fake), ...over }), text)
    await app.start()
    await app.sync()
    vi.setSystemTime(now + 60_000)
    const file = await app.files.add('Foto.jpg', 'image/jpeg', photo)
    app.runner.send('main', 'Schau', false, [file])
    return file
  }

  it('a photo is in the repo before the message that shows it', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const file = await sent(fake)
    await app!.sync()
    expect(fake.history().slice(0, 2)).toEqual(['ensemble: sync', 'ensemble: files'])
    expect(fake.bytes(`uploads/${file.id}/Foto.jpg`)).toEqual(photo)
    expect(messages(fake)[0][1]).toContain(file.id)
  })

  it('a message waits for its photo when the upload fails, and both follow later', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const file = await sent(fake)
    fake.failures.push({ method: 'POST', path: /\/git\/blobs$/, status: 502, times: 1 })
    await app!.sync()
    expect(store.get().syncStatus).toBe('error')
    expect(messages(fake)).toEqual([])
    vi.setSystemTime(now + 120_000)
    await app!.sync()
    expect(fake.bytes(`uploads/${file.id}/Foto.jpg`)).toEqual(photo)
    expect(messages(fake)).toHaveLength(1)
  })

  it('quitting the PC sends the photo along as well', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    let quit: (() => Promise<void>) | null = null
    const file = await sent(fake, { onQuit: (cb) => (quit = cb) })
    await quit!()
    expect(fake.bytes(`uploads/${file.id}/Foto.jpg`)).toEqual(photo)
    expect(messages(fake)).toHaveLength(1)
  })

  it('once a day the repo loses files nobody needs any more', async () => {
    const id = `f${(now - 60 * 24 * HOUR).toString(36)}0123456789`
    const fake = new FakeGitHub({ 'README.md': 'Daten', [`uploads/${id}/alt.jpg`]: 'alt' })
    app = new Ensemble(platform({ fake, secrets: linked(fake) }), text)
    await app.start()
    await app.sync()
    expect(fake.bytes(`uploads/${id}/alt.jpg`)).toBeNull()
  })

  it('opens a file on the PC, saves it on the phone and says when it is gone', async () => {
    const saved: [string, string][] = []
    const opened: string[] = []
    const here = platform({ saved })
    app = new Ensemble(here, text)
    await app.start()
    const file = await app.files.add('Plan.txt', 'text/plain', new TextEncoder().encode('Montag'))
    expect(await app.openFile(file)).toBe('saved')
    expect(saved).toEqual([['Plan.txt', 'Montag']])
    expect(await app.openFile({ ...file, id: 'f0' })).toBe('gone')
    Object.assign(here, { files: { ...here.files, path: async (id: string, name: string) => `/daten/${id}/${name}` }, pc: { openPath: async (path: string) => void opened.push(path) } })
    expect(await app.openFile(file)).toBe('opened')
    expect(opened).toEqual([`/daten/${file.id}/Plan.txt`])
    expect(saved).toHaveLength(1)
  })

  it('a reset leaves no file behind on the device', async () => {
    app = new Ensemble(platform(), text)
    await app.start()
    await app.files.add('Foto.jpg', 'image/jpeg', photo)
    await app.resetAll()
    expect(await idbFiles(filesDb).ids()).toEqual([])
  })
})

describe('pairing and setup', () => {
  const routineToken = 'sk-ant-oat01-routine'

  it('a phone paired with the code from the PC gets the repo, the settings, the accounts and the cloud access', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    store.set({ settings: { ...settings, name: 'Alex' }, accounts: [account({ id: 'pro', cloud: { routineId: 'trig_01ABC', startsPerDay: 5 } }), account({ id: 'api', kind: 'api' })] })
    app = new Ensemble(platform({ fake, secrets: { 'routine:pro': routineToken, api: 'sk-ant-api03-x' } }), text)
    await app.start()
    await app.connectRepo(fake.repo, fake.token)
    const code = await app.pairingCode()
    app.stop()
    expect(readPairing(code!)).toEqual({ repo: fake.repo, github: fake.token, routines: { pro: routineToken } })
    const pushed = fake.files()[paths.settings]

    await clear(createStore('ensemble', 'kv'))
    store.set(initialState(), true)
    const phoneSecrets: Record<string, string> = {}
    app = new Ensemble({ ...platform({ fake, secrets: phoneSecrets }), kind: 'android', name: 'Handy' }, text)
    await app.start()
    expect(store.get().settings.onboarded).toBe(false)
    expect(await app.pair(readPairing(code!)!)).toBeNull()
    expect(store.get().settings).toMatchObject({ onboarded: true, name: 'Alex' })
    expect(store.get().accounts.map((a) => a.id).sort()).toEqual(['api', 'pro'])
    expect(phoneSecrets).toEqual({ github: fake.token, 'routine:pro': routineToken })
    expect(store.get().secrets).toMatchObject({ github: true, 'routine:pro': true })
    await app.sync()
    expect(fake.files()[paths.settings]).toBe(pushed)
  })

  it('the code takes the way to the school along, so the phone stays current on its own', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const untis = new FakeUntis()
    untis.days = { '2026-12-11': [entry('2026-12-11', '08:00', '08:50', ['M', 'Mathematik'])] }
    const access = { server: untis.server, school: untis.school, name: 'Testschule', user: untis.user, password: untis.password }
    const pcSecrets: Record<string, string> = {}
    app = new Ensemble({ ...platform({ fake, secrets: pcSecrets }), untis: untis.send }, text)
    await app.start()
    await app.connectRepo(fake.repo, fake.token)
    await app.feeds.connect('untis', access)
    vi.setSystemTime(now + 60_000)
    await app.sync()
    const code = await app.pairingCode()
    app.stop()
    expect(JSON.parse(fake.files()['state/feeds/untis.json'])).toMatchObject({ name: 'Testschule', events: [{ title: 'Mathematik' }] })

    await clear(createStore('ensemble', 'kv'))
    store.set(initialState(), true)
    const phoneSecrets: Record<string, string> = {}
    const visits = untis.requests.length
    app = new Ensemble({ ...platform({ fake, secrets: phoneSecrets }), kind: 'android', name: 'Handy', untis: untis.send }, text)
    await app.start()
    await app.pair(readPairing(code!)!)
    expect(JSON.parse(phoneSecrets.untis)).toEqual(access)
    expect(store.get().secrets.untis).toBe(true)
    expect(store.get().feeds.untis.events).toHaveLength(1)
    app.tick()
    await app.feeds.refresh(2 * HOUR)
    expect(untis.requests).toHaveLength(visits)
  })

  it('looks into the repo before it asks the school', async () => {
    const fake = new FakeGitHub({ 'state/feeds/untis.json': JSON.stringify(feed([lesson('2026-12-11', '08:00', '08:50', 'Mathematik')], { fetchedAt: now - HOUR / 2 })) })
    const untis = new FakeUntis()
    const gate = held(fake)
    const secrets = linked(fake, { untis: JSON.stringify({ server: untis.server, school: untis.school, name: 'Testschule', user: untis.user, password: untis.password }) })
    app = new Ensemble({ ...platform({ github: gate.fetch, secrets }), untis: untis.send }, text)
    await app.start()
    app.tick()
    expect(store.get().secrets.untis).toBe(true)
    gate.release()
    await app.sync()
    app.tick()
    await app.feeds.refresh(2 * HOUR)
    expect(untis.requests).toEqual([])
    expect(store.get().feeds.untis.events).toHaveLength(1)
    vi.setSystemTime(now + 2 * HOUR)
    app.tick()
    await vi.waitFor(() => expect(untis.paths()).toContain('GET /api/rest/view/v1/timetable/entries'))
    await vi.waitFor(() => expect(store.get().feeds.untis.fetchedAt).toBeGreaterThanOrEqual(now + 2 * HOUR))
  })

  const asked: string[][] = []
  const link = { url: 'https://signed.example/1', until: now + 60_000 }
  const phone: PhoneBridge = { app: async () => null, link: async (...args) => (asked.push(args), link), onProgress: () => () => undefined, saveApp: async () => '' }

  it('a PC without a connected repo has no code to show', async () => {
    app = new Ensemble({ ...platform(), phone }, text)
    await app.start()
    expect(await app.pairingCode()).toBeNull()
    expect(await app.phoneLink()).toBeNull()
    expect(asked).toEqual([])
  })

  it('shares the phone app through the connected repo, with its own token', async () => {
    const fake = new FakeGitHub()
    app = new Ensemble({ ...platform({ fake, secrets: linked(fake) }), phone }, text)
    await app.start()
    expect(await app.phoneLink()).toEqual(link)
    expect(asked).toEqual([[fake.repo, fake.token]])
  })

  const setup = (over: Partial<SetupFile> = {}): SetupFile => {
    const read = readSetupFile(
      JSON.stringify({
        ensemble: 1,
        github: { repo: 'alex/ensemble-daten', token: 'test-token' },
        claude: [
          { existingLogin: true, allowPct: 80, share: 60, routine: { id: 'trig_01ABC', token: routineToken } },
          { name: 'Zweitabo', setupToken: 'sk-ant-oat01-second', routine: { id: 'trig_02DEF', token: 'sk-ant-oat01-routine2', startsPerDay: 3 } },
        ],
        ...over,
      }),
    )
    if ('error' in read) throw new Error(read.error)
    return read.file
  }

  it('a setup file connects the repo, adds both subscriptions with their cloud access, and a second run changes nothing', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const secrets: Record<string, string> = {}
    app = new Ensemble(platform({ fake, secrets }), text)
    await app.start()
    expect(await app.importSetup(setup())).toEqual({ accounts: 2, cloud: 2, problem: null })
    const [login, second] = store.get().accounts
    expect(store.get().repo).toEqual({ name: 'alex/ensemble-daten', branch: 'main' })
    expect(login).toMatchObject({ kind: 'subscription', name: 'subscription', existingLogin: true, device: store.get().deviceId, share: 60, weeklyReservePct: 20, cloud: { routineId: 'trig_01ABC', startsPerDay: 5 } })
    expect(second).toMatchObject({ name: 'Zweitabo', existingLogin: false, cloud: { routineId: 'trig_02DEF', startsPerDay: 3 } })
    expect(second.fingerprint).toBeTruthy()
    expect(secrets).toEqual({ github: 'test-token', [second.id]: 'sk-ant-oat01-second', [`routine:${login.id}`]: routineToken, [`routine:${second.id}`]: 'sk-ant-oat01-routine2' })
    await app.importSetup(setup())
    expect(store.get().accounts.map((a) => a.id)).toEqual([login.id, second.id])
  })

  it('a setup file can name the account by its e-mail, and one from this PC takes the e-mail over', async () => {
    const claude = new FakeClaude([login({ source: 'pc' })])
    app = new Ensemble({ ...platform({ fake: new FakeGitHub({ 'README.md': 'Daten' }) }), local: claude.bridge }, text)
    await app.start()
    await app.importSetup(setup({ claude: [{ name: 'Pro', email: 'mia@example.test', existingLogin: false }, { name: 'Hier', existingLogin: true }] }))
    expect(liveAccounts()).toMatchObject([{ name: 'Pro', email: 'mia@example.test' }, { name: 'Hier', email: 'alex@example.test', org: 'org-1' }])
    await app.importSetup(setup({ claude: [{ email: 'Mia@example.test', existingLogin: false, allowPct: 70 }] }))
    expect(liveAccounts()).toMatchObject([{ name: 'Pro', weeklyReservePct: 30 }, { name: 'Hier' }])
  })

  it('a secret that cannot be stored leaves no half account behind', async () => {
    const p = platform()
    p.secrets.set = async () => {
      throw new Error('Encryption is not available.')
    }
    app = new Ensemble(p, text)
    await app.start()
    await expect(app.importSetup(setup({ github: undefined }))).rejects.toThrow('Encryption')
    expect(store.get().accounts).toEqual([])
  })

  it('a refused repo stops the setup before anything is saved', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    fake.isPrivate = false
    const secrets: Record<string, string> = {}
    app = new Ensemble(platform({ fake, secrets }), text)
    await app.start()
    await expect(app.importSetup(setup())).rejects.toEqual(new RepoRefused('public'))
    expect(store.get().accounts).toEqual([])
    expect(secrets).toEqual({})
  })
})

describe('ChatGPT on this PC', () => {
  it('reads the limits of each ChatGPT login here and notices one that is gone', async () => {
    const limits: Record<string, UsageSnapshot | null> = { gpt: { five_hour: { utilization: 30, resets_at: new Date(now + HOUR).toISOString() } }, old: null }
    const codex = { limits: async (id: string) => limits[id] ?? null, signedIn: async () => ['gpt', 'old'], status: async () => ({ state: 'ready' }) } as unknown as CodexBridge
    store.set({ accounts: ['gpt', 'old', 'far'].map((id) => account({ id, kind: 'chatgpt', existingLogin: true, device: 'laptop' })) })
    app = new Ensemble({ ...platform(), codex }, text)
    await app.start()
    await vi.waitFor(() => expect(store.get().chatgpt).toEqual(['gpt']))
    expect(store.get().usage.gpt).toMatchObject({ fiveHour: { utilization: 30, resetsAt: now + HOUR }, error: null })
    expect(store.get().usage.far).toBeUndefined()
  })
})

describe('signing in by e-mail', () => {
  const ref = { email: 'alex@example.test', org: 'org-1' }

  async function start(claude: FakeClaude, secrets: Record<string, string> = {}) {
    app = new Ensemble({ ...platform({ secrets }), local: claude.bridge }, text)
    await app.start()
    return app
  }

  it('signs the account in on this PC, and work that waited for it goes on at once', async () => {
    store.set({ accounts: [account({ id: 'pro', ...ref })], usage: { pro: usage({ error: 'authentication_failed', errorUntil: now + HOUR, errors: 4 }) } })
    const claude = new FakeClaude([login({ ended: true })])
    const a = await start(claude)
    a.runner.send('main', 'Hallo')
    await vi.waitFor(() => expect(Object.values(store.get().jobs)[0].state).toBe('waiting'))
    expect(await a.signIn(liveAccounts()[0], '')).toMatchObject({ id: 'pro', ...ref })
    expect(claude.asked).toEqual(['alex@example.test'])
    await vi.waitFor(() => expect(claude.started).toHaveLength(1))
    expect(claude.started[0]).toMatchObject({ kind: 'subscription', secret: null, login: ref })
    expect(store.get().usage.pro.error).toBeNull()
    await vi.waitFor(() => expect(claude.probed).toContain('alex@example.test'))
  })

  it('a sign-in with another e-mail goes to its own account and leaves the first one alone', async () => {
    store.set({ accounts: [account({ id: 'pro', ...ref })] })
    const claude = new FakeClaude([login()])
    claude.answer = login({ email: 'mia@example.test', org: 'org-2' })
    const a = await start(claude)
    const other = await a.signIn(liveAccounts()[0], 'alex@example.test')
    expect(other).toMatchObject({ email: 'mia@example.test', org: 'org-2', name: 'subscription' })
    expect(other.id).not.toBe('pro')
    expect(liveAccounts().find((x) => x.id === 'pro')).toMatchObject(ref)
    expect(await a.signIn(null, 'mia@example.test')).toMatchObject({ id: other.id })
    expect(liveAccounts()).toHaveLength(2)
  })

  it('a new account is only kept once the sign-in worked, with the settings chosen for it', async () => {
    const claude = new FakeClaude()
    const a = await start(claude)
    const draft = account({ id: 'neu', name: 'Arbeit', weeklyReservePct: 40 })
    claude.bridge.login = async () => Promise.reject(new Error('Die Anmeldung wurde abgebrochen.'))
    await expect(a.signIn(draft, 'mia@example.test')).rejects.toThrow('abgebrochen')
    expect(liveAccounts()).toEqual([])
    claude.bridge = new FakeClaude().bridge
    app!.stop()
    const again = await start(new FakeClaude())
    expect(await again.signIn(draft, 'mia@example.test')).toMatchObject({ id: 'neu', name: 'Arbeit', weeklyReservePct: 40, email: 'mia@example.test' })
    expect(await again.signIn(account({ id: 'doppelt' }), 'mia@example.test')).toMatchObject({ id: 'neu' })
    expect(liveAccounts()).toHaveLength(1)
  })

  it('signing in to an account without an e-mail joins it with the one that has it already', async () => {
    store.set({ accounts: [account({ id: 'pro', order: 0, createdAt: 1, ...ref }), account({ id: 'alt', order: 1, createdAt: 2, existingLogin: true, device: 'laptop' })] })
    const a = await start(new FakeClaude())
    expect(await a.signIn(liveAccounts()[1], '')).toMatchObject({ id: 'pro' })
    expect(liveAccounts()).toHaveLength(1)
  })

  it('ChatGPT signed in on this PC works at once and shows whose account it is', async () => {
    const signedIn: string[] = []
    const codex = { limits: async () => null, signedIn: async () => signedIn, status: async () => ({ state: 'ready' }) } as unknown as CodexBridge
    app = new Ensemble({ ...platform(), codex }, text)
    await app.start()
    signedIn.push('gpt')
    await app.chatgptSignedIn(account({ id: 'gpt', kind: 'chatgpt' }), 'alex@example.test')
    expect(liveAccounts()).toMatchObject([{ id: 'gpt', email: 'alex@example.test' }])
    expect(store.get().chatgpt).toEqual(['gpt'])
  })

  it('accounts from before learn their e-mail from Claude Code on this PC, and twins become one', async () => {
    const legacy = { existingLogin: true, weeklyReservePct: 20 }
    store.set({
      deviceId: 'pc',
      accounts: [
        account({ id: 'laptop', order: 0, createdAt: 1, ...legacy, device: 'laptop', ...ref, enabled: false }),
        account({ id: 'pc', order: 1, createdAt: 2, ...legacy, device: 'pc', cloud: { routineId: 'trig_1', startsPerDay: 5 } }),
        account({ id: 'far', order: 2, createdAt: 3, ...legacy, device: 'tower' }),
      ],
    })
    await start(new FakeClaude([login({ source: 'pc' })]), { 'routine:pc': 'sk-ant-oat01-routine' })
    expect(liveAccounts().map((a) => a.id)).toEqual(['laptop', 'far'])
    expect(liveAccounts()[0]).toMatchObject({ ...ref, enabled: true, cloud: { routineId: 'trig_1' } })
    expect(liveAccounts()[1].email).toBeUndefined()
    expect(store.get().secrets['routine:laptop']).toBe(true)
    app!.tick()
    expect(store.get().devices.pc.freeSubscription).toBe(true)
  })

  it('one e-mail in two organisations stays two accounts', async () => {
    store.set({ accounts: [account({ id: 'own', ...ref }), account({ id: 'team', email: ref.email, org: 'org-2' })] })
    await start(new FakeClaude([login()]))
    expect(liveAccounts()).toHaveLength(2)
  })

  it('signing out counts only here, removing the account signs out every device', async () => {
    store.set({ accounts: [account({ id: 'pro', ...ref })] })
    const claude = new FakeClaude([login()])
    const a = await start(claude)
    await a.signOut('pro')
    expect(claude.list).toEqual([])
    expect(liveAccounts()).toHaveLength(1)
    claude.list = [login()]
    store.set({ accounts: [account({ id: 'pro', ...ref, deletedAt: now })] })
    await a.refreshLogins()
    expect(claude.list).toEqual([])
  })

  it('reminds once a day when a login ends soon or has ended', async () => {
    store.set({ settings: { ...settings, notify: { ...settings.notify, 'needs-you': true } }, accounts: [account({ id: 'pro', ...ref })] })
    const claude = new FakeClaude([login({ expiresAt: now + 30 * 24 * HOUR })])
    const a = await start(claude)
    const notes: string[] = []
    a.platform.notify = async (n) => void notes.push(n.title)
    vi.stubGlobal('document', { visibilityState: 'hidden', hasFocus: () => false })
    try {
      claude.list = [login({ expiresAt: now + 3 * 24 * HOUR })]
      await a.refreshLogins()
      a.tick()
      a.tick()
      expect(notes).toEqual(['loginSoon'])
      vi.setSystemTime(now + 24 * HOUR)
      a.tick()
      claude.list = [login({ ended: true })]
      await a.refreshLogins()
      a.tick()
      a.tick()
      expect(notes).toEqual(['loginSoon', 'loginSoon', 'loginEnded'])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a token whose account another device already merged moves to the account that stayed', async () => {
    const secrets: Record<string, string> = { gone: 'sk-ant-oat01-same' }
    store.set({ accounts: [account({ id: 'kept', createdAt: 1, fingerprint: 'f1' }), account({ id: 'gone', createdAt: 2, fingerprint: 'f1', deletedAt: now })] })
    await start(new FakeClaude(), secrets)
    expect(secrets).toEqual({ kept: 'sk-ant-oat01-same' })
    expect(store.get().secrets).toMatchObject({ kept: true, gone: false })
  })
})

describe('one subscription on several devices', () => {
  const ref = { email: 'alex@example.test', org: 'org-1' }
  const here = { existingLogin: true, device: 'pc' }
  const cloud = (routineId: string) => ({ routineId, startsPerDay: 5 })
  const shared = (accounts: Account[]) => ({ 'README.md': 'Daten', 'state/accounts.json': JSON.stringify({ accounts, usage: {} }) })
  const inRepo = (fake: FakeGitHub) => (JSON.parse(fake.files()['state/accounts.json']) as { accounts: Account[] }).accounts
  const seen = (id: string, over: Partial<Device> = {}): Device => ({ id, name: 'Laptop', kind: 'desktop', seenAt: now - HOUR, freeSubscription: false, ...over })

  async function start(p: Platform) {
    store.set({ deviceId: 'pc' })
    app = new Ensemble(p, text)
    await app.start()
    return app
  }

  it('what was changed on the phone while the PC was off survives the first start after the update', async () => {
    const changed = account({ id: 'pro', ...here, name: 'Privat', weeklyReservePct: 50, cloud: cloud('trig_1'), updatedAt: now - HOUR })
    const fake = new FakeGitHub(shared([changed]))
    store.set({ accounts: [account({ id: 'pro', ...here, name: 'Claude-Abo', updatedAt: now - 24 * HOUR })] })
    const a = await start({ ...platform({ fake, secrets: linked(fake) }), local: new FakeClaude([login({ source: 'pc' })]).bridge })
    await a.sync()
    await a.refreshLogins()
    expect(liveAccounts()).toMatchObject([{ ...ref, name: 'Privat', weeklyReservePct: 50, cloud: { routineId: 'trig_1' } }])
    vi.setSystemTime(now + 60_000)
    await a.sync()
    expect(inRepo(fake)).toMatchObject([{ ...ref, name: 'Privat', weeklyReservePct: 50, cloud: { routineId: 'trig_1' } }])
  })

  it('works on this PC before the first sync, twins wait for it', async () => {
    const fake = new FakeGitHub(shared([]))
    const gate = held(fake)
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref }), account({ id: 'alt', createdAt: 2, ...here })] })
    const a = await start({ ...platform({ github: gate.fetch, secrets: linked(fake) }), local: new FakeClaude([login({ source: 'pc' })]).bridge })
    expect(liveAccounts()).toMatchObject([{ id: 'pro', ...ref }, { id: 'alt', ...ref }])
    gate.release()
    await a.sync()
    expect(liveAccounts().map((x) => x.id)).toEqual(['pro'])
  })

  it('twins also wait while a locked keyring keeps the repo closed', async () => {
    const fake = new FakeGitHub(shared([]))
    const base = platform({ fake, secrets: linked(fake) })
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref }), account({ id: 'alt', createdAt: 2, ...ref })] })
    await start({ ...base, local: new FakeClaude().bridge, secrets: { ...base.secrets, get: async () => null } })
    expect(liveAccounts()).toHaveLength(2)
  })

  it('a cloud token never ends up at the routine of another device', async () => {
    const secrets: Record<string, string> = { 'routine:alt': 'sk-ant-oat01-laptop' }
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref, cloud: cloud('trig_1') }), account({ id: 'alt', createdAt: 2, ...ref, cloud: cloud('trig_2') })] })
    await start({ ...platform({ secrets }), local: new FakeClaude().bridge })
    expect(liveAccounts()).toMatchObject([{ id: 'pro', cloud: { routineId: 'trig_1' } }])
    expect(secrets).toEqual({})
    expect(store.get().secrets).toMatchObject({ 'routine:pro': false, 'routine:alt': false })
  })

  it('cloud access that was removed does not come back with a device that was away', async () => {
    const secrets: Record<string, string> = { 'routine:alt': 'sk-ant-oat01-laptop' }
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref }), account({ id: 'alt', createdAt: 2, ...ref, cloud: cloud('trig_1'), deletedAt: now - HOUR })] })
    await start({ ...platform({ secrets }), local: new FakeClaude().bridge })
    expect(liveAccounts()[0].cloud).toBeUndefined()
    expect(secrets).toEqual({})
  })

  it('secrets the keyring does not give out now stay and move once it does', async () => {
    const secrets: Record<string, string> = { alt: 'sk-ant-oat01-same', 'routine:alt': 'sk-ant-oat01-routine' }
    const saved = { ...secrets }
    let locked = true
    const p = (): Platform => {
      const base = platform({ secrets })
      return { ...base, local: new FakeClaude().bridge, secrets: { ...base.secrets, get: (key) => (locked ? Promise.resolve(null) : base.secrets.get(key)) } }
    }
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref }), account({ id: 'alt', createdAt: 2, ...ref, cloud: cloud('trig_1') })] })
    await start(p())
    expect(secrets).toEqual(saved)
    app!.stop()
    locked = false
    await start(p())
    expect(secrets).toEqual({ pro: 'sk-ant-oat01-same', 'routine:pro': 'sk-ant-oat01-routine' })
    expect(liveAccounts()).toMatchObject([{ id: 'pro', cloud: { routineId: 'trig_1' } }])
  })

  it('starts even when nothing can be stored', async () => {
    const full = async () => Promise.reject(new Error('ENOSPC: no space left on device'))
    const base = platform({ secrets: { alt: 'sk-ant-oat01-same' } })
    store.set({ accounts: [account({ id: 'pro', createdAt: 1, ...ref }), account({ id: 'alt', createdAt: 2, ...ref })] })
    await start({ ...base, local: new FakeClaude().bridge, secrets: { ...base.secrets, set: full, remove: full } })
    expect(store.get().ready).toBe(true)
  })

  it('an account another device still needs stays until that device is up to date', async () => {
    const twins = [account({ id: 'pro', createdAt: 1, ...ref, updatedAt: 1 }), account({ id: 'laptop', createdAt: 2, ...ref, existingLogin: true, device: 'laptop', updatedAt: 1 })]
    const others = { laptop: seen('laptop'), alt: seen('alt', { seenAt: now - 30 * 24 * HOUR }), handy: seen('handy', { kind: 'android' }) }
    const fake = new FakeGitHub({ ...shared(twins), ...Object.fromEntries(Object.entries(others).map(([id, d]) => [`state/devices/${id}.json`, JSON.stringify(d)])) })
    const a = await start({ ...platform({ fake, secrets: linked(fake) }), local: new FakeClaude([login()]).bridge })
    await a.sync()
    expect(liveAccounts().map((x) => x.id)).toEqual(['pro', 'laptop'])
    fake.write({ 'state/devices/laptop.json': JSON.stringify(seen('laptop', { version: '0.5.0' })) })
    await a.sync()
    expect(liveAccounts().map((x) => x.id)).toEqual(['pro'])
  })

  it('signing in at the entry of another computer uses the account with that e-mail and leaves the entry alone', async () => {
    const old = account({ id: 'laptop', createdAt: 1, existingLogin: true, device: 'laptop', name: 'Laptop' })
    store.set({ devices: { laptop: seen('laptop') }, accounts: [old, account({ id: 'pro', createdAt: 2, ...ref })] })
    const a = await start({ ...platform(), local: new FakeClaude().bridge })
    expect(await a.signIn(old, ref.email)).toMatchObject({ id: 'pro' })
    const other = await a.signIn(old, 'mia@example.test')
    expect(other).toMatchObject({ email: 'mia@example.test' })
    expect(liveAccounts().map((x) => x.id).sort()).toEqual(['laptop', 'pro', other.id].sort())
    expect(liveAccounts().find((x) => x.id === 'laptop')).toEqual(old)
  })

  it('an entry whose computer is gone can be taken over', async () => {
    const old = account({ id: 'laptop', createdAt: 1, existingLogin: true, device: 'laptop', weeklyReservePct: 40 })
    store.set({ devices: { laptop: seen('laptop', { seenAt: now - 8 * 24 * HOUR }) }, accounts: [old] })
    const a = await start({ ...platform(), local: new FakeClaude().bridge })
    expect(await a.signIn(old, ref.email)).toMatchObject({ id: 'laptop', ...ref, weeklyReservePct: 40 })
  })

  it('an old entry joins the account that already has the e-mail of this PC, not the other way round', async () => {
    const fake = new FakeGitHub(shared([account({ id: 'mia', createdAt: 2, email: 'mia@example.test', org: 'org-2', name: 'Mia', weeklyReservePct: 40 })]))
    store.set({ accounts: [account({ id: 'alt', createdAt: 1, ...here, name: 'Alex' })] })
    const a = await start({ ...platform({ fake, secrets: linked(fake) }), local: new FakeClaude([login({ source: 'pc', email: 'mia@example.test', org: 'org-2' })]).bridge })
    expect(liveAccounts()).toMatchObject([{ id: 'alt', email: 'mia@example.test' }])
    await a.sync()
    expect(liveAccounts()).toMatchObject([{ id: 'mia', name: 'Mia', weeklyReservePct: 40 }])
  })

  it('a cloud token refused before gets another try after a restart, after pairing and when the access is saved again', async () => {
    const fake = new FakeGitHub(shared([]))
    const refused = { pro: usage({ cloudError: 'token', cloudCheckedAt: 1 }) }
    store.set({ accounts: [account({ id: 'pro', ...ref, cloud: cloud('trig_1') })], usage: refused })
    const a = await start(platform({ fake }))
    expect(store.get().usage.pro.cloudError).toBeNull()
    store.set({ usage: refused })
    await a.pair({ repo: fake.repo, github: fake.token, routines: { pro: 'sk-ant-oat01-routine' } })
    expect(store.get().usage.pro.cloudError).toBeNull()
    store.set({ usage: { pro: usage({ cloudError: 'routine', cloudCheckedAt: 1 }) } })
    await a.saveCloudAccess('pro', 'trig_2', 'sk-ant-oat01-routine')
    expect(store.get().usage.pro).toMatchObject({ cloudError: null, cloudCheckedAt: now })
  })

  it('tells the others which version it runs', async () => {
    await start(platform())
    app!.tick()
    expect(store.get().devices.pc.version).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

describe('leaving the app', () => {
  const page = (visibilityState: string) => {
    const doc = Object.assign(new EventTarget(), { visibilityState, focused: visibilityState === 'visible', hasFocus: () => doc.focused })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', new EventTarget())
    return doc
  }
  const evening = new Date('2026-12-11T19:00:00').getTime()
  const gym = () => item({ title: 'Gym', day: '2026-12-11' })
  const notes: { title: string; body: string }[] = []
  const run = async (items: PlanItem[], over: Partial<Platform> = {}) => {
    store.set({ settings: { ...store.get().settings, notify: { ...settings.notify, plan: true } } })
    putPlan(items)
    app = new Ensemble({ ...platform(), notify: async (n) => void notes.push(n), ...over }, (key, vars) => (vars?.left ? `${key} ${vars.left} ${vars.n}` : key))
    await app.start()
    return app
  }

  beforeEach(() => void (notes.length = 0))
  afterEach(() => {
    app?.stop()
    app = null
    vi.unstubAllGlobals()
  })

  it('sends what changed right away', async () => {
    const doc = page('visible')
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const a = await run([], platform({ fake, secrets: linked(fake) }))
    await a.sync()
    putPlan([gym()])
    const planned = () => Object.entries(fake.files()).some(([path, text]) => path.startsWith('state/plan/') && text.includes('Gym'))
    await a.sync()
    expect(planned()).toBe(false)
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(planned()).toBe(true))
  })

  it('holds answers back while you are learning, so a round is one change', async () => {
    const doc = page('visible')
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const a = await run([], platform({ fake, secrets: linked(fake) }))
    const { set } = saveSet(readSet('# T\nFach: AC\n\n## A\n\n### Karte\nEins?\n= 1\n\n### Karte\nZwei?\n= 2').set)
    vi.setSystemTime(Date.now() + 60_000)
    await a.sync()
    const saved = () => Object.keys(fake.files()).some((path) => path.startsWith('state/learn/progress/'))
    saveReview(set.id, set.tasks[0].id, 3)
    vi.setSystemTime(Date.now() + 40_000)
    await a.sync()
    expect(saved()).toBe(false)
    saveReview(set.id, set.tasks[1].id, 3)
    vi.setSystemTime(Date.now() + 80_000)
    await a.sync()
    expect(saved()).toBe(false)
    vi.setSystemTime(Date.now() + 20_000)
    await a.sync()
    expect(saved()).toBe(true)
    saveReview(set.id, set.tasks[0].id, 3)
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(store.get().dirty).toEqual([]))
  })

  it('lets the PC remind of what is open once in the evening, also when the app starts again', async () => {
    page('hidden')
    const a = await run([gym()])
    a.tick()
    expect(notes).toEqual([])
    vi.setSystemTime(evening)
    a.tick()
    a.tick()
    expect(notes).toEqual([{ title: 'planStart 1 1', body: 'Gym', tag: 'plan' }])
    a.stop()
    const again = await run([])
    again.tick()
    expect(notes).toHaveLength(1)
  })

  it('waits with the reminder while you are looking', async () => {
    const doc = page('visible')
    const a = await run([gym()])
    vi.setSystemTime(evening)
    a.tick()
    expect(notes).toEqual([])
    doc.focused = false
    a.tick()
    expect(notes).toHaveLength(1)
  })

  it('has no reminder for the day when nothing was open at that time', async () => {
    page('hidden')
    const a = await run([])
    vi.setSystemTime(evening)
    a.tick()
    putPlan([gym()])
    a.tick()
    expect(notes).toEqual([])
  })

  it('leaves the reminder to the background check on the phone', async () => {
    page('hidden')
    const a = await run([gym()], { kind: 'android', background: async () => ({ starts: [] }) })
    vi.setSystemTime(evening)
    a.tick()
    expect(notes).toEqual([])
  })
})

describe('material from Teams', () => {
  const file = (name: string) => ({ path: `/sites/ac/Dokumente/${name}`, name, folder: '', size: 1000, at: '2026-12-10T08:00:00Z' })

  it('is looked for by the PC, and the note leads to the subject', async () => {
    const list = vi.fn(async () => ({ files: ['a.pptx', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'].map(file), skipped: 0, cut: false }))
    const notes: unknown[] = []
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden', hasFocus: () => false }))
    vi.stubGlobal('window', new EventTarget())
    try {
      const folder = { host: 'testschule.sharepoint.com', web: '/sites/ac', path: '/sites/ac/Dokumente', name: '2A Chemie', seen: [] }
      store.set({ settings: { ...settings, notify: { ...settings.notify, material: true } }, subjects: { f1: { id: 'f1', name: 'AC', folder, createdAt: 1, updatedAt: 1 } } })
      app = new Ensemble({ ...platform(), teams: { list } as unknown as TeamsBridge, notify: async (n) => void notes.push(n) }, (key, vars) => [key, ...Object.values(vars ?? {})].join(' '))
      await app.start()
      await vi.waitFor(() => expect(notes).toEqual([{ title: 'newMaterial AC', body: 'more a.pptx, b.pdf, c.pdf 2', tag: 'learn-f1' }]))
      app.tick()
      expect(list).toHaveBeenCalledTimes(1)
    } finally {
      app?.stop()
      app = null
      vi.unstubAllGlobals()
    }
  })
})

describe('background check on the phone', () => {
  const say: AppText = (key, vars) => (key === 'taskDone' ? `Fertig: ${vars?.title}` : text(key))

  function phone(fake: FakeGitHub, secrets: Record<string, string>, reports: BackgroundReport[] = []) {
    const configs: (BackgroundConfig | null)[] = []
    const p: Platform = { ...platform({ fake, secrets }), kind: 'android', name: 'Handy', background: async (config) => (configs.push(config), reports.shift() ?? { starts: [] }) }
    return { p, configs }
  }

  it('gets the repo, the cloud access and the replies already seen, and its starts count for today', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    store.set({
      settings: { ...settings, name: 'Alex' },
      accounts: [account({ id: 'pro', cloud: { routineId: 'trig_01ABC', startsPerDay: 5 } }), account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: now } }), account({ id: 'api', kind: 'api' })],
      cloudSeen: { r1: { steps: {}, tools: {}, files: [], results: ['job-1'] } },
    })
    const secrets = linked(fake, { 'routine:pro': 'sk-ant-oat01-routine', api: 'sk-ant-api03-x' })
    const { p, configs } = phone(fake, secrets, [{ starts: [{ account: 'pro', at: now - HOUR }, { account: 'pro', at: now - 24 * HOUR }, { account: 'gone', at: now }] }])
    app = new Ensemble(p, say)
    await app.start()
    await vi.waitFor(() => expect(store.get().usage.pro?.cloudStarts).toEqual({ [store.get().deviceId]: { day: utcDay(now), count: 1 } }))
    expect(configs[0]).toMatchObject({
      repo: fake.repo,
      branch: 'main',
      github: fake.token,
      device: store.get().deviceId,
      routines: { pro: 'sk-ant-oat01-routine' },
      prompts: { brief: builtinPrompt('brief', 'Alex'), checkin: builtinPrompt('checkin', 'Alex'), week: builtinPrompt('week', 'Alex') },
      texts: { taskDone: 'Fertig: {title}', needsYou: 'needsYou', needs: 'cloudNeedsSoon', reply: 'reply', plan: { open: 'planOpen', start: 'planStart' } },
      seen: ['job-1'],
    })
    expect(configs[0]!.system).toContain('steht bei jeder Nachricht dabei')
    expect(configs[0]!.chatgpt).toContain('Du bist ChatGPT')
    expect(store.get().usage.gone).toBeUndefined()
  })

  it('is told right away when the phone leaves the repo, and not again for nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now })
    const fake = new FakeGitHub({ 'README.md': 'Daten' })
    const { p, configs } = phone(fake, linked(fake))
    app = new Ensemble(p, say)
    await app.start()
    await vi.waitFor(() => expect(configs).toHaveLength(1))
    expect(configs[0]).toMatchObject({ repo: fake.repo })
    store.set((s) => ({ settings: { ...s.settings } }))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(configs).toHaveLength(1)
    await app.disconnectRepo()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(configs).toEqual([expect.objectContaining({ repo: fake.repo }), null])
  })
})
