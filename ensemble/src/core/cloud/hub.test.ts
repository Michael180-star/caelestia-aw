import { beforeEach, describe, expect, it } from 'vitest'
import { initialState, store } from '../store'
import { account } from '../testkit'
import { createGitHub } from '../github/api'
import { FakeGitHub } from '../github/fake'
import { RepoSync } from '../github/sync'
import { storeHost } from '../sync/host'
import { CloudHub, ResumeGone, type CloudApply } from './hub'
import { FireError } from './fire'
import type { CloudJob, RunResult, RunStep, RunTool } from './protocol'

const T0 = Date.parse('2026-12-19T10:00:00Z')
const MIN = 60_000
const acc = account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 5 } })

function recorder() {
  const log = { steps: [] as [string, RunStep, boolean][], tools: [] as [string, RunTool][], outputs: [] as string[][], results: [] as [string, RunResult][], settled: [] as string[], late: [] as string[][], lost: [] as string[], takeOver: [] as string[], gone: [] as string[] }
  const apply: CloudApply = {
    step: (job, step, running) => void log.steps.push([job.id, step, running]),
    tool: async (job, tool) => void log.tools.push([job.id, tool]),
    output: (_job, file) => void log.outputs.push([file.id, file.name, file.path]),
    result: (job, result) => void log.results.push([job.id, result]),
    settled: (id, _run, status, late) => void (log.settled.push(`${id}:${status}`), log.late.push(late)),
    lost: (id) => (log.lost.push(id), true),
    takeOver: (job) => (log.takeOver.push(job.id), true),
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

function cloudPush(fake: FakeGitHub, run: string, files: Record<string, unknown>, alive: Partial<{ current: string | null; until: number | null; done: string[]; ended: boolean }> = {}) {
  const content: Record<string, string> = { 'alive.json': JSON.stringify({ run, at: clock, until: null, current: null, done: [], ended: false, ...alive }) }
  for (const [path, value] of Object.entries(files)) content[path] = typeof value === 'string' ? value : JSON.stringify(value)
  fake.write(content, `claude/ensemble-${run}`, { orphan: !fake.head(`claude/ensemble-${run}`), message: 'ensemble: cloud', date: clock })
}

beforeEach(() => {
  clock = T0
  store.set({ ...initialState(), deviceId: 'pc', accounts: [acc], secrets: { 'routine:pro': true } })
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
    await expect(hub.dispatch({ job: job('j3', 'chat'), account: acc, keepAliveMin: 10, resume: first.run })).rejects.toBeInstanceOf(ResumeGone)
    const queued = await hub.dispatch({ job: job('j4'), account: acc, keepAliveMin: 10 })
    expect(queued).toMatchObject({ run: first.run, fired: false })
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
