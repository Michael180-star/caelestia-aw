import { beforeEach, describe, expect, it } from 'vitest'
import { initialState, store } from '../store'
import { account, usage } from '../testkit'
import { createGitHub } from '../github/api'
import { FakeGitHub } from '../github/fake'
import { cloudFiles } from '../github/setup'
import { RepoSync } from '../github/sync'
import { storeHost } from '../sync/host'
import { CloudHub, ResumeGone, type CloudApply } from './hub'
import { FireError } from './fire'
import { SETTINGS_FILE, settingsFor } from './gear'
import type { CloudJob, RunAlive, RunResult, RunStep, RunTool } from './protocol'

const T0 = Date.parse('2026-12-19T10:00:00Z')
const MIN = 60_000
const acc = account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 5 } })
const gpt = account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: 1 } })

function recorder() {
  const log = { steps: [] as [string, RunStep, boolean][], tools: [] as [string, RunTool][], outputs: [] as string[][], results: [] as [string, RunResult][], accounts: [] as (string | undefined)[], started: [] as [string, number][], settled: [] as string[], late: [] as string[][], lost: [] as string[], why: [] as (string | undefined)[], takeOver: [] as string[], gone: [] as string[] }
  const apply: CloudApply = {
    started: (job, at) => void log.started.push([job.id, at]),
    step: (job, step, running) => void log.steps.push([job.id, step, running]),
    tool: async (job, tool) => void log.tools.push([job.id, tool]),
    output: (_job, file) => void log.outputs.push([file.id, file.name, file.path]),
    result: (job, result, info) => void (log.results.push([job.id, result]), log.accounts.push(info?.account)),
    settled: (id, _run, status, late) => void (log.settled.push(`${id}:${status}`), log.late.push(late)),
    lost: (id, _run, why) => (log.lost.push(id), log.why.push(why), true),
    takeOver: (job, _run, why) => (log.takeOver.push(job.id), log.why.push(why), true),
    gone: (id) => void log.gone.push(id),
  }
  return { log, apply }
}

function setup(fireStatus = 200, headers: Record<string, string> = {}) {
  const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
  fake.clock = () => clock
  const fires: string[] = []
  const fireFetch = (async (_url: string, init: RequestInit) => {
    fires.push(JSON.parse(init.body as string).text)
    const n = fires.length
    return new Response(JSON.stringify({ claude_code_session_id: `session_${n}`, claude_code_session_url: `https://claude.ai/code/session_${n}` }), { status: fireStatus, headers })
  }) as unknown as typeof fetch
  const repo = new RepoSync(createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch }), storeHost(), 'main')
  const { log, apply } = recorder()
  const hub = new CloudHub({ repo: () => repo, fetch: fireFetch, token: async () => 'sk-ant-oat01-test', apply, now: () => clock })
  return { fake, fires, repo, hub, log }
}

let clock = T0
const job = (id: string, kind: CloudJob['kind'] = 'task'): Omit<CloudJob, 'run'> => ({ id, kind, title: 'Recherche', prompt: 'Mach es', system: 'System', threadId: 'main', taskId: kind === 'task' ? `t-${id}` : undefined, origin: 'pc', createdAt: clock })
const branchOf = (fires: string[], i = 0) => /zweig=(\S+)/.exec(fires[i])![1]

function cloudPush(fake: FakeGitHub, run: string, files: Record<string, unknown>, alive: Partial<RunAlive> = {}) {
  const content: Record<string, string> = { 'alive.json': JSON.stringify({ run, at: clock, until: null, current: null, done: [], ended: false, ...alive }) }
  for (const [path, value] of Object.entries(files)) content[path] = typeof value === 'string' ? value : JSON.stringify(value)
  fake.write(content, `claude/ensemble-${run}`, { orphan: !fake.head(`claude/ensemble-${run}`), message: 'ensemble: cloud', date: clock })
}

beforeEach(() => {
  clock = T0
  store.set({ ...initialState(), deviceId: 'pc', accounts: [acc, gpt], secrets: { 'routine:pro': true } })
})

describe('cloud hub', () => {
  it('fires a fresh run, writes run info and job in one commit and counts the start', async () => {
    const { fake, fires, hub, repo } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    expect(d).toMatchObject({ fired: true, url: 'https://claude.ai/code/session_1' })
    expect(fires).toEqual([`lauf=${d.run} zweig=main`])
    expect(branchOf(fires)).toBe('main')
    const files = fake.files()
    expect(JSON.parse(files[`cloud/runs/${d.run}.json`])).toMatchObject({ run: d.run, account: 'pro', device: 'pc', keepAliveMin: 10, sessionUrl: 'https://claude.ai/code/session_1' })
    expect(JSON.parse(files[`cloud/inbox/${d.run}/j1.json`])).toMatchObject({ id: 'j1', run: d.run, kind: 'task', prompt: 'Mach es' })
    expect(fake.history()[0]).toBe('ensemble: cloud')
    expect(store.get().usage.pro.cloudStarts).toEqual({ pc: { day: '2026-12-19', count: 1 } })
    expect(hub.warm('pro')).toBe(true)
  })

  it('queues work into an awake run instead of firing again, and resumes only an idle run', async () => {
    const { fake, fires, hub, repo } = setup()
    await repo.pull()
    const first = await hub.dispatch({ job: job('j1', 'chat'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, first.run, { 'out/j1/result.json': { status: 'done', text: 'Hallo', at: clock } }, { done: ['j1'], until: clock + 10 * MIN })
    await repo.pull()
    await hub.collect()
    const again = await hub.dispatch({ job: job('j2', 'chat'), account: acc, keepAliveMin: 10, resume: first.run })
    expect(again).toMatchObject({ run: first.run, fired: false })
    expect(fires).toHaveLength(1)
    expect(fake.files()[`cloud/inbox/${first.run}/j2.json`]).toBeTruthy()
    const queued = await hub.dispatch({ job: job('j3'), account: acc, keepAliveMin: 10 })
    expect(queued).toMatchObject({ run: first.run, fired: false })
    await expect(hub.dispatch({ job: job('j4', 'chat'), account: acc, keepAliveMin: 10, resume: first.run })).rejects.toBeInstanceOf(ResumeGone)
  })

  it('blocks the account on 429 until Retry-After and marks a bad token', async () => {
    const limited = setup(429, { 'retry-after': '600' })
    await limited.repo.pull()
    await expect(limited.hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })).rejects.toBeInstanceOf(FireError)
    expect(store.get().usage.pro.cloudBlockedUntil).toBe(T0 + 600_000)
    expect(limited.fake.files()['cloud/runs']).toBeUndefined()
    expect(Object.keys(limited.fake.files())).toEqual(['README.md'])
    store.set({ usage: {} })
    const bad = setup(401)
    await bad.repo.pull()
    await expect(bad.hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })).rejects.toMatchObject({ reason: 'token' })
    expect(store.get().usage.pro.cloudError).toBe('token')
  })

  it('stops firing once the daily starts are used and queues into a busy run instead', async () => {
    const { fake, fires, hub, repo } = setup()
    const one = { ...acc, cloud: { routineId: 'trig_pro', startsPerDay: 1 } }
    await repo.pull()
    const first = await hub.dispatch({ job: job('j1'), account: one, keepAliveMin: 10 })
    const queued = await hub.dispatch({ job: job('j2', 'chat'), account: one, keepAliveMin: 10 })
    expect(queued.run).toBe(first.run)
    clock += 11 * MIN
    cloudPush(fake, first.run, {}, { current: 'j1' })
    await repo.pull()
    await hub.collect()
    expect((await hub.dispatch({ job: job('j3', 'chat'), account: one, keepAliveMin: 10 })).run).toBe(first.run)
    cloudPush(fake, first.run, {}, { ended: true, done: ['j1', 'j2', 'j3'] })
    await hub.collect()
    await expect(hub.dispatch({ job: job('j4', 'chat'), account: one, keepAliveMin: 10 })).rejects.toMatchObject({ status: 429 })
    expect(fires).toHaveLength(1)
    expect(store.get().usage.pro.cloudBlockedUntil).toBe(Date.parse('2026-12-20T00:00:00Z'))
  })

  it('never fires while the account is blocked: a chat waits in a warm run, without one nothing is sent', async () => {
    const { fires, hub, repo } = setup()
    await repo.pull()
    const first = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    store.set((s) => ({ usage: { ...s.usage, pro: { ...s.usage.pro, cloudBlockedUntil: clock + 10 * MIN } } }))
    expect((await hub.dispatch({ job: job('j2', 'chat'), account: acc, keepAliveMin: 10 })).run).toBe(first.run)
    expect(fires).toHaveLength(1)
    await expect(hub.dispatch({ job: job('j3', 'chat'), account: acc, keepAliveMin: 10, fresh: true })).rejects.toMatchObject({ status: 429, retryAt: clock + 10 * MIN })
    expect(fires).toHaveLength(1)
  })

  it('applies steps, tools, files and the result once, and a device that loses the result touches nothing', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, {
      'progress/j1/1.json': { n: 1, at: clock, text: 'Suche Quellen' },
      'progress/j1/2.json': { n: 2, at: clock, text: 'Schreibe Bericht' },
      'out/j1/tools/1.json': { n: 1, at: clock, name: 'remember', input: { fact: 'mag Tee' } },
      'out/j1/files/bericht.md': '# Bericht',
      'out/j1/result.json': { status: 'done', text: 'Fertig', at: clock },
    }, { done: ['j1'], until: clock + 10 * MIN })
    await hub.collect()
    expect(log.steps.map(([id, s, running]) => `${id}:${s.n}:${running}`)).toEqual(['j1:1:false', 'j1:2:false'])
    expect(log.tools.map(([, t]) => t.name)).toEqual(['remember'])
    expect(log.outputs).toEqual([[expect.stringMatching(/^out-j1-[0-9a-f]{12}$/), 'bericht.md', 'files/j1/bericht.md']])
    expect(fake.files()['files/j1/bericht.md']).toBe('# Bericht')
    expect(log.results.map(([id, r]) => `${id}:${r.text}`)).toEqual(['j1:Fertig'])
    expect(log.settled).toEqual(['j1:done'])
    await hub.collect()
    expect(log.tools).toHaveLength(1)
    expect(log.results).toHaveLength(1)

    const phone = recorder()
    store.set({ deviceId: 'phone', cloudSeen: {} })
    const other = new CloudHub({ repo: () => new RepoSync(createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch }), storeHost(), 'main'), fetch, token: async () => null, apply: phone.apply, now: () => clock })
    await other.collect()
    expect(phone.log.steps).toHaveLength(0)
    expect(phone.log.tools).toHaveLength(0)
    expect(phone.log.outputs).toHaveLength(0)
    expect(phone.log.results).toHaveLength(0)
    expect(phone.log.settled).toEqual(['j1:done'])
  })

  it('leaves ChatGPT alone for a while when Claude heard nothing from it', async () => {
    const { fake, hub, repo } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    clock += 40 * MIN
    cloudPush(fake, d.run, { 'out/j1/result.json': { status: 'done', text: 'Selbst gemacht', at: clock, silent: { account: 'gpt', url: 'https://github.test/pull/4' } } }, { done: ['j1'], until: clock + 10 * MIN })
    await repo.pull()
    await hub.collect()
    expect(store.get().usage.gpt.cloudBlockedUntil).toBe(clock + 5 * 60 * MIN)
  })

  it('hands back the notes the cloud never saw before it finished', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    await hub.note(d.run, 'j1', 'Bitte auf Englisch')
    const seen = clock
    clock += 1000
    await hub.note(d.run, 'j1', 'Und kürzer')
    cloudPush(fake, d.run, { 'out/j1/result.json': { status: 'done', text: 'Done', at: clock, notes: seen } }, { done: ['j1'], until: clock + 10 * MIN })
    await hub.collect()
    expect(log.settled).toEqual(['j1:done'])
    expect(log.late).toEqual([['Und kürzer']])
  })

  it('never queues work into a run that is about to end', async () => {
    const { fake, fires, hub, repo } = setup()
    await repo.pull()
    const first = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    clock += 2 * MIN
    cloudPush(fake, first.run, {}, { current: null, until: clock - 1000 })
    await hub.dispatch({ job: job('j2'), account: acc, keepAliveMin: 10 })
    await hub.collect()
    const next = await hub.dispatch({ job: job('j3'), account: acc, keepAliveMin: 10 })
    expect(next.run).not.toBe(first.run)
    expect(fires).toHaveLength(2)
  })

  it('marks the newest step as running until a result arrives', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, { 'progress/j1/1.json': { n: 1, at: clock, text: 'Lese' } }, { current: 'j1' })
    await hub.collect()
    expect(log.steps.map(([, s, running]) => `${s.n}:${running}`)).toEqual(['1:true'])
  })

  it('hands a job from a run that never started back to its device once and marks it moved', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    clock += 5 * MIN
    await hub.collect()
    expect(log.lost).toEqual([])
    clock += 6 * MIN
    await hub.collect()
    expect(log.lost).toEqual(['j1'])
    await new Promise((r) => setTimeout(r, 0))
    await hub.collect()
    expect(log.lost).toEqual(['j1'])
    expect(fake.files()[`cloud/inbox/${d.run}/j1.moved`]).toBe('{}')
    expect(hub.warm('pro')).toBe(false)
  })

  it('leaves a lost job to its device while that device is around, and takes it over once it is away', async () => {
    const { fake, hub, repo, log } = setup()
    store.set({ deviceId: 'phone', devices: { pc: { id: 'pc', name: 'PC', kind: 'desktop', seenAt: clock, freeSubscription: true } } })
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, { 'progress/j1/1.json': { n: 1, at: clock, text: 'Lese' } }, { current: 'j1' })
    clock += 31 * MIN
    store.set((s) => ({ devices: { pc: { ...s.devices.pc, seenAt: clock - 2 * MIN } } }))
    await hub.collect()
    expect([log.lost, log.takeOver]).toEqual([[], []])
    store.set((s) => ({ devices: { pc: { ...s.devices.pc, seenAt: clock - 11 * MIN } } }))
    await hub.collect()
    await hub.collect()
    expect([log.lost, log.takeOver]).toEqual([[], ['j1']])
    expect(fake.files()[`cloud/inbox/${d.run}/j1.moved`]).toBe('{}')
    expect(Object.entries(fake.files()).find(([p]) => p.endsWith('/cloud-lost-j1.json'))?.[1]).toContain('"device":"phone"')
  })

  it('lets only one device handle a lost job', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    expect(await repo.claim('cloud-lost-j1', clock, 'phone')).toBe(true)
    clock += 11 * MIN
    await hub.collect()
    expect([log.lost, log.takeOver]).toEqual([[], []])
    expect(fake.files()[`cloud/inbox/${d.run}/j1.moved`]).toBeUndefined()
  })

  it('tells its device once when another device took one of its jobs over', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, {}, { current: 'j1' })
    await hub.collect()
    fake.write({ [`cloud/inbox/${d.run}/j1.moved`]: '{}' }, 'main')
    await repo.pull()
    await hub.collect()
    await hub.collect()
    expect(log.gone).toEqual(['j1'])
    expect(log.lost).toEqual([])
  })

  it('ignores a late result for a moved job and a cancelled one', async () => {
    const { fake, hub, repo, log } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    await hub.cancel(d.run, 'j1')
    cloudPush(fake, d.run, { 'out/j1/tools/1.json': { n: 1, at: clock, name: 'notify', input: {} }, 'out/j1/result.json': { status: 'done', text: 'zu spät', at: clock } }, { done: ['j1'] })
    await hub.collect()
    expect(log.tools).toEqual([])
    expect(log.results).toEqual([])
    expect(log.settled).toEqual(['j1:done'])
  })

  it('cleans up an ended run an hour after its last push, once every result is handled', async () => {
    const { fake, hub, repo } = setup()
    await repo.pull()
    const d = await hub.dispatch({ job: job('j1'), account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, { 'out/j1/result.json': { status: 'done', text: 'ok', at: clock } }, { done: ['j1'], ended: true })
    await hub.collect()
    expect(fake.head(`claude/ensemble-${d.run}`)).toBeTruthy()
    clock += 61 * MIN
    await hub.collect()
    expect(fake.head(`claude/ensemble-${d.run}`)).toBeNull()
    expect(Object.keys(fake.files()).filter((p) => p.startsWith('cloud/'))).toEqual([])
    expect(fake.history()[0]).toBe('ensemble: cleanup')
    expect(store.get().cloudSeen[d.run]).toBeUndefined()
    expect(hub.known(d.run)).toBe(false)
  })

  it('keeps a run whose job was never answered for a week, then gives up', async () => {
    const { fake, hub, repo, log } = setup()
    const pcAround = () => store.set({ devices: { pc: { id: 'pc', name: 'PC', kind: 'desktop', seenAt: clock, freeSubscription: false } } })
    store.set({ deviceId: 'phone' })
    await repo.pull()
    const d = await hub.dispatch({ job: { ...job('j1'), origin: 'pc' }, account: acc, keepAliveMin: 10 })
    cloudPush(fake, d.run, {}, { ended: true })
    pcAround()
    await hub.collect()
    clock += 2 * 24 * 60 * MIN
    pcAround()
    await hub.collect()
    expect(fake.head(`claude/ensemble-${d.run}`)).toBeTruthy()
    clock += 6 * 24 * 60 * MIN
    pcAround()
    await hub.collect()
    expect(fake.head(`claude/ensemble-${d.run}`)).toBeNull()
    expect(log.takeOver).toEqual([])
  })
})

describe('cloud hub that saves tokens', () => {
  type Alive = Partial<RunAlive>
  const open: Alive = { until: T0 + 90 * MIN }
  const gearIn = (fake: FakeGitHub) => (['lean', 'links', 'all'] as const).find((gear) => fake.files()[SETTINGS_FILE] === settingsFor(gear))

  async function world(first: Partial<Parameters<CloudHub['dispatch']>[0]> = {}) {
    const w = setup()
    w.fake.write({ ...cloudFiles(), [SETTINGS_FILE]: settingsFor('lean') })
    const send = (id: string, over: Partial<Parameters<CloudHub['dispatch']>[0]> = {}) => w.hub.dispatch({ job: job(id, 'chat'), account: acc, keepAliveMin: 45, gear: 'lean', ...over })
    const { run } = await send('j1', first)
    const answer = async (alive: Alive = {}, result: Partial<RunResult> = {}) => {
      cloudPush(w.fake, run, { 'out/j1/result.json': { status: 'done', text: 'Hallo', at: clock, ...result } }, { done: ['j1'], gear: 'lean', rest: clock, ...open, ...alive })
      await w.hub.collect()
    }
    return { ...w, send, run, answer }
  }

  it('a run gets what its job needs, and nothing is taken from one that is still starting', async () => {
    const { fake, hub, run, send } = await world()
    expect([gearIn(fake), JSON.parse(fake.files()[`cloud/runs/${run}.json`]).gear]).toEqual(['lean', 'lean'])
    const links = await send('j2', { gear: 'links' })
    expect([links.fired, gearIn(fake)]).toEqual([true, 'links'])
    const third = await send('j3', { fresh: true })
    expect([third.fired, gearIn(fake), JSON.parse(fake.files()[`cloud/runs/${third.run}.json`]).gear]).toEqual([true, 'links', 'links'])
    for (const id of [links.run, third.run]) cloudPush(fake, id, {}, { current: 'j2', gear: 'links' })
    await hub.collect()
    await send('j4', { fresh: true })
    expect(gearIn(fake)).toBe('lean')
  })

  it('a job that needs connections joins only a run that has them', async () => {
    const { run, send, answer } = await world()
    await answer()
    expect((await send('j2', { gear: 'links' })).run).not.toBe(run)
    const rich = await world({ gear: 'links' })
    await rich.answer({ gear: 'links' })
    expect((await rich.send('j2', { gear: 'links' })).run).toBe(rich.run)
  })

  it('looks at the runs before it decides', async () => {
    const { fake, fires, run, answer } = await world()
    await answer()
    const { apply } = recorder()
    const repo = new RepoSync(createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch }), storeHost(), 'main')
    const other = new CloudHub({ repo: () => repo, fetch, token: async () => 'sk-ant-oat01-test', apply, now: () => clock })
    expect((await other.dispatch({ job: job('j2', 'chat'), account: acc, keepAliveMin: 45, gear: 'lean' })).run).toBe(run)
    expect(fires).toHaveLength(1)
  })

  it('a waiting run without a sign of life gets no more work', async () => {
    const { hub, run, send, answer } = await world()
    await answer()
    clock += 6 * MIN
    await hub.collect()
    expect((await send('j2')).run).not.toBe(run)
  })

  it('a job that a waiting run does not take moves on to another one', async () => {
    const { fake, hub, log, run, send, answer } = await world()
    await answer()
    clock += MIN
    expect((await send('j2')).run).toBe(run)
    clock += MIN
    cloudPush(fake, run, {}, { ...open, done: ['j1'], gear: 'lean', rest: T0 })
    await hub.collect()
    expect(log.lost).toEqual([])
    clock += 1.5 * MIN
    await hub.collect()
    expect([log.lost, log.why]).toEqual([['j2'], ['deaf']])
    expect(fake.files()[`cloud/inbox/${run}/j2.moved`]).toBe('{}')
    expect((await send('j2')).run).not.toBe(run)
  })

  it('a long conversation gone cold is left behind while starts are left', async () => {
    const heavy = { tokens: 60_000 }
    const one = await world()
    await one.answer(heavy)
    clock += 2 * MIN
    expect((await one.send('j2', { resume: one.run })).run).toBe(one.run)
    const two = await world()
    await two.answer(heavy)
    clock += 5 * MIN
    cloudPush(two.fake, two.run, {}, { ...open, ...heavy, done: ['j1'], rest: clock - 5 * MIN })
    await two.hub.collect()
    await expect(two.send('j2', { resume: two.run })).rejects.toBeInstanceOf(ResumeGone)
    const last = { ...acc, cloud: { routineId: 'trig_pro', startsPerDay: 3 } }
    expect((await two.send('j2', { resume: two.run, account: last })).run).toBe(two.run)
  })

  it('a task does not drag a long conversation along', async () => {
    const { run, send, answer } = await world()
    await answer({ tokens: 60_000 })
    expect((await send('j2', { job: job('j2') })).run).not.toBe(run)
  })

  it('a chat joins a run that only answers chats instead of starting another, but never waits for a task', async () => {
    const { run, send } = await world()
    expect((await send('j2')).run).toBe(run)
    expect((await send('j3', { resume: run })).run).toBe(run)
    const busy = await world({ job: job('j1') })
    expect((await busy.send('j2')).run).not.toBe(busy.run)
  })

  it('a limit in the middle of a job pauses the account and hands the job back at once', async () => {
    const { fake, fires, hub, log, run, send } = await world()
    await send('j2')
    cloudPush(fake, run, {}, { current: 'j1', gear: 'lean', limit: { text: "You've hit your limit", resetsAt: clock + 90 * MIN } })
    await hub.collect()
    await hub.collect()
    expect([log.lost, log.why]).toEqual([['j1', 'j2'], ['limit', 'limit']])
    expect(store.get().usage.pro.blockedUntil).toBe(clock + 90 * MIN)
    expect(fake.files()[`cloud/inbox/${run}/j1.moved`]).toBe('{}')
    expect(hub.warm('pro')).toBe(false)
    expect(fires).toHaveLength(1)
  })

  it('a run that ended in the middle of a job is lost at once', async () => {
    const { fake, hub, log, run } = await world()
    cloudPush(fake, run, {}, { current: 'j1', ended: true })
    await hub.collect()
    expect([log.lost, log.why]).toEqual([['j1'], [undefined]])
  })

  it('a job whose run turns out to lack connections goes on with them, without a word to the human', async () => {
    const { hub, log, fake, run, answer } = await world()
    await answer({}, { status: 'ask', needs: 'Gmail', text: 'Dafür brauche ich …' })
    await hub.collect()
    expect([log.lost, log.why, log.results, log.settled]).toEqual([['j1'], ['links'], [], []])
    expect(fake.files()[`cloud/inbox/${run}/j1.moved`]).toBe('{}')
    const rich = await world({ gear: 'links' })
    await rich.answer({ gear: 'links' }, { status: 'ask', needs: 'Gmail', text: 'Dafür brauche ich …' })
    expect([rich.log.lost, rich.log.results.map(([, r]) => r.needs), rich.log.settled]).toEqual([[], ['Gmail'], ['j1:ask']])
  })

  it('another device goes on with the connections when the one that asked is away', async () => {
    store.set({ deviceId: 'phone' })
    const { log, answer } = await world()
    await answer({}, { status: 'ask', needs: 'Gmail', text: 'Dafür brauche ich …' })
    expect([log.takeOver, log.why, log.results]).toEqual([['j1'], ['links'], []])
  })
})

describe('cloud hub with ChatGPT', () => {
  const ask = async (o: Partial<Parameters<CloudHub['dispatch']>[0]> = {}) => {
    const world = setup()
    await world.repo.pull()
    const d = await world.hub.dispatch({ job: job('j1'), account: gpt, keepAliveMin: 10, ...o })
    return { ...world, d }
  }
  const usageOf = () => store.get().usage.gpt

  it('opens a pull request with the order and writes run info and job', async () => {
    const { fake, fires, hub, d } = await ask()
    expect(d).toMatchObject({ fired: true, url: 'https://github.com/alex/ensemble-daten/pull/1' })
    expect(d.run).toMatch(/^gpt-/)
    expect(fires).toEqual([])
    expect(fake.pulls).toMatchObject([{ title: 'Ensemble: Recherche', head: `ensemble/chatgpt-${d.run}`, base: 'main', state: 'open' }])
    for (const part of ['ENSEMBLE-ANTWORT j1 FERTIG', 'System', 'Jetzt ist Sa 19.12.2026', 'Mach es']) expect(fake.pulls[0].body).toContain(part)
    expect(fake.files(`ensemble/chatgpt-${d.run}`)[`auftraege/${d.run}.md`]).toContain('Beschreibung des Pull Requests')
    const files = fake.files()
    expect(JSON.parse(files[`cloud/runs/${d.run}.json`])).toMatchObject({ run: d.run, account: 'gpt', device: 'pc', firedAt: T0, pr: 1, sessionUrl: d.url })
    expect(JSON.parse(files[`cloud/inbox/${d.run}/j1.json`])).toMatchObject({ id: 'j1', run: d.run, prompt: 'Mach es' })
    expect(Object.keys(files).filter((p) => p.startsWith('auftraege'))).toEqual([])
    expect(hub.warm('gpt')).toBe(false)
    const second = await hub.dispatch({ job: job('j2'), account: gpt, keepAliveMin: 10 })
    expect([second.run === d.run, fake.pulls.length]).toEqual([false, 2])
    await expect(hub.dispatch({ job: job('j3'), account: gpt, keepAliveMin: 10, resume: d.run })).rejects.toBeInstanceOf(ResumeGone)
  })

  it('tells a probe nothing about the person', async () => {
    const { fake } = await ask({ job: { ...job('j1', 'probe'), title: 'Test', prompt: 'Sag Bereit' }, fresh: true })
    expect(fake.pulls[0].title).toBe('Ensemble: Test')
    expect(fake.pulls[0].body).toContain('Sag Bereit')
    for (const part of ['System', 'Jetzt ist']) expect(fake.pulls[0].body).not.toContain(part)
  })

  it('knows a running test until its answer is there, and a new test takes its place', async () => {
    const { fake, hub, log, d } = await ask({ job: job('p1', 'probe'), fresh: true })
    expect(hub.testing('pro')).toBeNull()
    expect(hub.testing('gpt')).toEqual({ since: T0, url: d.url, started: false })
    clock += MIN
    fake.answer(1, 'ENSEMBLE-START p1')
    await hub.collect()
    expect(hub.testing('gpt')).toEqual({ since: T0, url: d.url, started: true })
    const next = await hub.dispatch({ job: job('p2', 'probe'), account: gpt, keepAliveMin: 0, fresh: true })
    expect(fake.pulls.map((p) => p.state)).toEqual(['closed', 'open'])
    expect(hub.testing('gpt')).toEqual({ since: clock, url: next.url, started: false })
    fake.answer(2, 'ENSEMBLE-ANTWORT p2 FERTIG\nBereit')
    await hub.collect()
    expect(hub.testing('gpt')).toBeNull()
    expect(log.results.map(([id]) => id)).toEqual(['p2'])
  })

  it('sends nothing while the account is blocked, except for a test', async () => {
    const { fake, hub, repo } = setup()
    await repo.pull()
    store.set({ usage: { gpt: usage({ cloudBlockedUntil: T0 + MIN }) } })
    await expect(hub.dispatch({ job: job('j1'), account: gpt, keepAliveMin: 10 })).rejects.toMatchObject({ status: 429, retryAt: T0 + MIN })
    expect(fake.pulls).toEqual([])
    await hub.dispatch({ job: job('j2', 'probe'), account: gpt, keepAliveMin: 0, fresh: true })
    expect(fake.pulls).toHaveLength(1)
  })

  it('notices a missing right and leaves nothing behind', async () => {
    const { fake, hub, repo } = setup()
    fake.pullRights = false
    await repo.pull()
    await expect(hub.dispatch({ job: job('j1'), account: gpt, keepAliveMin: 10 })).rejects.toMatchObject({ reason: 'token' })
    expect(usageOf().cloudError).toBe('rights')
    expect([...fake.refs.keys()]).toEqual(['main'])
    expect(Object.keys(fake.files())).toEqual(['README.md'])
    fake.pullRights = true
    await hub.dispatch({ job: job('j2'), account: gpt, keepAliveMin: 10 })
    expect(usageOf().cloudError).toBeNull()
  })

  it('takes the order back when it cannot be written down', async () => {
    const { fake, hub, repo } = setup()
    await repo.pull()
    fake.failures.push({ method: 'PATCH', path: /^\/git\/refs\/heads\/main$/, status: 500 })
    await expect(hub.dispatch({ job: job('j1'), account: gpt, keepAliveMin: 10 })).rejects.toMatchObject({ status: 500 })
    expect(fake.pulls.map((p) => p.state)).toEqual(['closed'])
    expect([...fake.refs.keys()]).toEqual(['main'])
    await hub.collect()
    expect(fake.calls.filter((c) => c.path.startsWith('/issues'))).toEqual([])
  })

  it('shows that ChatGPT works on it, once', async () => {
    const { fake, hub, log } = await ask()
    clock += MIN
    await hub.collect()
    expect(log.started).toEqual([])
    fake.answer(1, 'ENSEMBLE-START j1')
    await hub.collect()
    await hub.collect()
    expect(log.started).toEqual([['j1', clock]])
    expect(log.results).toEqual([])
    expect(fake.calls.filter((c) => c.path === '/issues/1/comments').map((c) => c.status)).toEqual([200, 200, 304])
  })

  it('turns the answer into a finished run, applies it once and closes the pull request', async () => {
    const { fake, hub, log, d } = await ask()
    clock += 5 * MIN
    fake.answer(1, 'ENSEMBLE-START j1')
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nDer Bericht liegt bei.\n```ensemble-tools\n[{"name":"remember","input":{"fact":"mag Tee"}}]\n```\n````ensemble-datei bericht.md\n# Bericht\n````')
    await hub.collect()
    expect(log.started).toEqual([])
    expect(log.tools).toEqual([['j1', { n: 1, at: clock, name: 'remember', input: { fact: 'mag Tee' } }]])
    expect(log.outputs).toEqual([[expect.stringMatching(/^out-j1-/), 'bericht.md', 'files/j1/bericht.md']])
    expect(fake.files()['files/j1/bericht.md']).toBe('# Bericht\n')
    expect(log.results).toEqual([['j1', { status: 'done', text: 'Der Bericht liegt bei.', at: clock }]])
    expect(log.accounts).toEqual(['gpt'])
    expect(log.settled).toEqual(['j1:done'])
    expect(fake.pulls[0].state).toBe('closed')
    expect([...fake.refs.keys()]).toEqual(['main', `claude/ensemble-${d.run}`])
    const calls = fake.calls.length
    await hub.collect()
    expect(log.results).toHaveLength(1)
    expect(fake.calls.slice(calls).filter((c) => c.path.startsWith('/issues'))).toEqual([])
  })

  it('takes over files from the branch of the pull request', async () => {
    const { fake, hub, log, d } = await ask()
    fake.write({ 'antwort/bild.png': 'PNG', 'antwort/daten/werte.csv': 'a;b', 'README.md': 'geändert' }, `ensemble/chatgpt-${d.run}`)
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nZwei Dateien.')
    await hub.collect()
    expect(log.outputs.map(([, name]) => name).sort()).toEqual(['bild.png', 'daten-werte.csv'])
    expect(fake.files()['files/j1/bild.png']).toBe('PNG')
    expect(fake.files()['README.md']).toBe('Ensemble')
  })

  it('accepts an answer without a marker after three quiet minutes', async () => {
    const { fake, hub, log } = await ask()
    fake.answer(1, 'Die Hauptstadt ist Wien.')
    await hub.collect()
    clock += 2 * MIN
    await hub.collect()
    expect(log.results).toEqual([])
    clock += MIN
    await hub.collect()
    expect(log.results.map(([, r]) => r.text)).toEqual(['Die Hauptstadt ist Wien.'])
  })

  it('leaves the answer to the device that was faster', async () => {
    const { fake, hub, log, d } = await ask()
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nBereit')
    fake.beforeWrite = (method, path) => {
      if (method !== 'POST' || path !== '/git/refs') return
      fake.beforeWrite = null
      cloudPush(fake, d.run, { 'out/j1/result.json': { status: 'done', text: 'vom Handy', at: clock } }, { done: ['j1'], ended: true })
    }
    await hub.collect()
    await hub.collect()
    expect(log.results.map(([, r]) => r.text)).toEqual(['vom Handy'])
  })

  it('gives up after half an hour without a sign and pauses the account', async () => {
    const { fake, hub, log, d } = await ask()
    clock += 29 * MIN
    await hub.collect()
    expect(log.lost).toEqual([])
    clock += 2 * MIN
    await hub.collect()
    await hub.collect()
    expect(log.lost).toEqual(['j1'])
    expect(usageOf().cloudBlockedUntil).toBe(clock + 5 * 60 * MIN)
    expect(fake.files()[`cloud/inbox/${d.run}/j1.moved`]).toBe('{}')
    expect(fake.pulls[0].state).toBe('closed')
    expect(fake.head(`ensemble/chatgpt-${d.run}`)).toBeNull()
  })

  it('waits three hours once ChatGPT has started', async () => {
    const { fake, hub, log } = await ask()
    clock += 10 * MIN
    fake.answer(1, 'ENSEMBLE-START j1')
    clock += 170 * MIN
    await hub.collect()
    expect(log.lost).toEqual([])
    clock += 11 * MIN
    await hub.collect()
    expect(log.lost).toEqual(['j1'])
  })

  it('an answer ends the pause of the account', async () => {
    const { fake, hub } = await ask()
    store.set({ usage: { gpt: usage({ cloudBlockedUntil: clock + 60 * MIN, cloudError: 'rights', cloudCheckedAt: 1 }) } })
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nBereit')
    await hub.collect()
    expect(usageOf()).toMatchObject({ cloudBlockedUntil: null, cloudError: null, cloudCheckedAt: clock })
  })

  it('closes the pull request of a cancelled order and ignores what still comes', async () => {
    const { fake, hub, log, d } = await ask()
    await hub.cancel(d.run, 'j1')
    expect(fake.pulls[0].state).toBe('closed')
    expect(fake.head(`ensemble/chatgpt-${d.run}`)).toBeNull()
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nzu spät')
    clock += 40 * MIN
    await hub.collect()
    expect([log.results, log.lost]).toEqual([[], []])
  })

  it('cleans up an hour later, also what stayed open', async () => {
    const { fake, hub, d } = await ask()
    fake.answer(1, 'ENSEMBLE-ANTWORT j1 FERTIG\nBereit')
    fake.failures.push({ method: 'PATCH', path: /^\/pulls\/1$/, status: 502 }, { method: 'DELETE', path: /chatgpt/, status: 502 })
    await hub.collect()
    expect(fake.pulls[0].state).toBe('open')
    clock += 61 * MIN
    await hub.collect()
    expect(fake.pulls[0].state).toBe('closed')
    expect([...fake.refs.keys()]).toEqual(['main'])
    expect(Object.keys(fake.files()).filter((p) => p.startsWith('cloud/'))).toEqual([])
    expect(hub.known(d.run)).toBe(false)
  })

  it('a missing right to read comments is a matter of the account, not of the repository', async () => {
    const { fake, hub } = await ask()
    fake.pullRights = false
    await hub.collect()
    const told = usageOf()
    expect(told.cloudError).toBe('rights')
    clock += MIN
    await hub.collect()
    expect(usageOf()).toBe(told)
    fake.pullRights = true
    fake.failures.push({ method: 'GET', path: /^\/issues\/1/, status: 500 })
    await expect(hub.collect()).rejects.toMatchObject({ status: 500 })
  })

  it('tidies up orders nobody knows about, once they are a day old', async () => {
    const { fake, hub, repo, d } = await ask()
    const born = (at: number) => at.toString(36) + 'abcdefghij'
    const branches = { old: `ensemble/chatgpt-gpt-${born(T0 - 25 * 60 * MIN)}`, young: `ensemble/chatgpt-gpt-${born(T0 - 60 * MIN)}`, helper: `claude/gpt-r${born(T0 - 25 * 60 * MIN)}-1`, own: 'claude/gpt-notizen' }
    for (const branch of Object.values(branches)) fake.write({ 'a.md': branch }, branch)
    await createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch }).openPull({ title: 'Ensemble: alt', body: '', head: branches.old, base: 'main' })
    await repo.pull()
    await hub.collect()
    await hub.tidy(clock)
    expect([...fake.refs.keys()].sort()).toEqual([branches.own, `ensemble/chatgpt-${d.run}`, branches.young, 'main'].sort())
    expect(fake.pulls.map((p) => p.state)).toEqual(['open', 'closed'])
  })
})
