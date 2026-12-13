import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialState, store } from './store'
import { Runner, SessionGone, type EngineAdapter, type EngineStart, type RunnerDeps } from './runner'
import { account, usage } from './testkit'
import { approvalFor } from './activity'
import { createTask, patchMessage, patchTask, upsertJob, upsertRoutine, upsertThread } from './actions'
import { mainThread } from './defaults'
import { continuePrompt } from './prompts'
import type { RunEvent, Routine } from './types'

const HOUR = 3_600_000
let clock = new Date('2026-12-11T10:00:00').getTime()

class FakeEngine implements EngineAdapter {
  starts: EngineStart[] = []
  emits: ((e: RunEvent) => void)[] = []
  steered: string[] = []
  approvals: [string, boolean][] = []
  gone = new Set<string>()
  ready = true
  stopped = 0
  available() {
    return this.ready
  }
  async start(req: EngineStart, emit: (e: RunEvent) => void) {
    this.starts.push(req)
    if (req.resume && this.gone.has(req.resume)) throw new SessionGone()
    this.emits.push(emit)
    return { steer: (t: string) => this.steered.push(t), stop: () => this.stopped++, approve: (id: string, allow: boolean) => this.approvals.push([id, allow]) }
  }
  emit(e: RunEvent, i = this.emits.length - 1) {
    this.emits[i](e)
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

function setup(over: Partial<RunnerDeps> = {}) {
  const local = new FakeEngine()
  const notes: string[] = []
  const runner = new Runner({
    engines: { local },
    platform: 'desktop',
    secret: async () => 'token',
    notify: (kind) => notes.push(kind),
    text: (key) => key,
    memory: () => '',
    now: () => clock,
    ...over,
  })
  return { runner, local, notes }
}

beforeEach(() => {
  clock = new Date('2026-12-11T10:00:00').getTime()
  store.set(
    {
      ...initialState(),
      deviceId: 'pc',
      accounts: [account({ id: 'pro', order: 0 }), account({ id: 'max', order: 1 })],
      secrets: { pro: true, max: true },
    },
    true,
  )
})

describe('runner', () => {
  it('limit-hit switches to the next account and resumes the same session', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    await flush()
    expect(local.starts[0].account.id).toBe('pro')
    local.emit({ type: 'session', sessionId: 'sess-1' })
    local.emit({ type: 'limit-hit', resetsAt: clock + 2 * HOUR })
    await flush()
    expect(local.stopped).toBe(1)
    expect(local.starts[1]).toMatchObject({ resume: 'sess-1', prompt: continuePrompt() })
    expect(local.starts[1].account.id).toBe('max')
    expect(store.get().usage.pro.blockedUntil).toBe(clock + 2 * HOUR)
  })

  it('a rejected login marks the account and moves the job to the next one', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Mails', goal: 'Sortieren' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'error', message: 'Not logged in', account: 'authentication_failed' })
    await flush()
    expect(store.get().usage.pro.error).toBe('authentication_failed')
    expect(local.starts[1].account.id).toBe('max')
    expect(store.get().tasks[task.id].status).toBe('running')
  })

  it('limit-hit with no account sets waiting with earliest reset and resumes on its own', async () => {
    store.set({ usage: { max: usage({ blockedUntil: clock + 3 * HOUR }) } })
    const { runner, local } = setup()
    const task = createTask({ title: 'Code', goal: 'Refactor' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    const job = Object.values(store.get().jobs)[0]
    expect(job).toMatchObject({ state: 'waiting', waitUntil: clock + HOUR })
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'waiting', waitUntil: clock + HOUR })
    expect(Object.values(store.get().messages).some((m) => m.kind === 'limit')).toBe(true)
    clock += HOUR
    runner.tick()
    await flush()
    expect(local.starts[1]).toMatchObject({ resume: 's', account: { id: 'pro' } })
  })

  it('resumes persisted waiting jobs after restart', async () => {
    store.set({ usage: { pro: usage({ blockedUntil: clock + HOUR }), max: usage({ blockedUntil: clock + HOUR }) } })
    const first = setup()
    const task = createTask({ title: 'A', goal: 'B' })
    first.runner.startTask(task.id)
    await flush()
    expect(first.local.starts).toHaveLength(0)
    clock += HOUR + 1
    const second = setup()
    second.runner.recover()
    await flush()
    expect(second.local.starts).toHaveLength(1)
  })

  it('running local job at startup resumes with continue prompt', async () => {
    const first = setup()
    const task = createTask({ title: 'A', goal: 'B' })
    first.runner.startTask(task.id)
    await flush()
    first.local.emit({ type: 'session', sessionId: 'sess-9' })
    const second = setup()
    second.runner.recover()
    await flush()
    expect(second.local.starts[0]).toMatchObject({ resume: 'sess-9', prompt: continuePrompt() })
  })

  it('chat messages steer a running chat instead of starting a second run', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Hallo')
    await flush()
    runner.send('main', 'Und noch was')
    expect(local.starts).toHaveLength(1)
    expect(local.steered).toEqual(['Und noch was'])
  })

  it('messages sent while a run waits for a limit join that run', async () => {
    store.set({ usage: { pro: usage({ blockedUntil: clock + HOUR }), max: usage({ blockedUntil: clock + HOUR }) } })
    const { runner, local } = setup()
    runner.send('main', 'Erste Frage')
    await flush()
    runner.send('main', 'Und noch was')
    const task = createTask({ title: 'Bericht', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    runner.startTask(task.id, 'Bitte auf Englisch')
    expect(Object.values(store.get().jobs)).toHaveLength(2)
    clock += 2 * HOUR
    runner.tick()
    await flush()
    expect(local.starts).toHaveLength(2)
    const [chat, work] = local.starts
    expect(chat.prompt).toContain('Erste Frage')
    expect(chat.prompt).toContain('Und noch was')
    expect(chat.prompt.indexOf('Erste Frage')).toBe(chat.prompt.lastIndexOf('Erste Frage'))
    expect(work.prompt).toContain('Bitte auf Englisch')
  })

  it('a message relayed from the phone steers the chat the PC is running', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Hallo')
    await flush()
    upsertJob({ id: 'j-phone', kind: 'chat', threadId: 'main', prompt: 'Noch was vom Handy', state: 'pending', waitUntil: null, attempts: 0, origin: 'phone', target: 'pc', createdAt: clock + 1, updatedAt: clock + 1 })
    runner.tick()
    await flush()
    expect(local.starts).toHaveLength(1)
    expect(local.steered).toEqual(['Noch was vom Handy'])
    expect(store.get().jobs['j-phone']).toBeUndefined()
  })

  it('chat reply text ends up in one assistant bubble', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Wie spät?')
    await flush()
    local.emit({ type: 'text', text: 'Gleich.' })
    local.emit({ type: 'text', text: 'Zehn Uhr.' })
    local.emit({ type: 'done', text: 'Zehn Uhr.' })
    const replies = Object.values(store.get().messages).filter((m) => m.role === 'assistant')
    expect(replies).toHaveLength(1)
    expect(replies[0]).toMatchObject({ text: 'Gleich.\n\nZehn Uhr.', pending: false })
  })

  it('brief creates tasks and starts the running ones', async () => {
    const { runner, local, notes } = setup()
    const routine: Routine = {
      id: 'brief', title: 'Morgen-Brief', prompt: '', builtin: 'brief', runOn: 'pc', enabled: true, threadId: 'main', lastRunAt: null, createdAt: clock, updatedAt: clock,
      schedule: { type: 'daily', time: '07:30', days: [1, 2, 3, 4, 5] },
    }
    upsertRoutine(routine)
    runner.runRoutine('brief')
    await flush()
    local.emit({ type: 'text', text: 'Guten Morgen.\n```ensemble-tasks\n[{"title":"Rechnung","status":"needs-you"},{"title":"Flüge","status":"running"}]\n```' })
    local.emit({ type: 'done', text: '' })
    await flush()
    const brief = Object.values(store.get().messages).find((m) => m.kind === 'brief')!
    expect(brief.text).toBe('Guten Morgen.')
    expect(brief.taskRefs).toHaveLength(2)
    expect(store.get().tasks[brief.taskRefs![0]].status).toBe('needs-you')
    expect(local.starts.at(-1)!.taskId).toBe(brief.taskRefs![1])
    expect(notes).toContain('brief')
  })

  it('android relays to an online PC and does not run the job itself', async () => {
    store.set({ deviceId: 'phone', devices: { pc: { id: 'pc', name: 'PC', kind: 'desktop', seenAt: clock - 10_000, freeSubscription: true } } })
    const { runner, local } = setup({ platform: 'android' })
    runner.send('main', 'Hallo')
    await flush()
    expect(local.starts).toHaveLength(0)
    expect(Object.values(store.get().jobs)[0]).toMatchObject({ target: 'pc', state: 'pending' })
    expect(store.get().dirty.some((d) => d.startsWith('/relay/'))).toBe(true)
  })

  it('cloud engine is only used with the home api account', async () => {
    const cloud = new FakeEngine()
    store.set({
      deviceId: 'phone',
      accounts: [account({ id: 'max' }), account({ id: 'other', kind: 'api' }), account({ id: 'home', kind: 'api' })],
      secrets: { max: true, other: true, home: true },
      cloud: { accountId: 'home', agentId: 'a', environmentId: 'e', memoryStoreId: 'm', syncStoreId: 's' },
    })
    const { runner } = setup({ platform: 'android', engines: { cloud } })
    runner.send('main', 'Hallo')
    await flush()
    expect(cloud.starts[0].account.id).toBe('home')
  })
})

describe('runner continuity', () => {
  const CLOUD = { accountId: 'home', agentId: 'a', environmentId: 'e', memoryStoreId: 'm', syncStoreId: 's' }
  const at = (t: number) => vi.setSystemTime((clock = t))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(clock)
    upsertThread(mainThread(clock, 'Ensemble'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function twoEngines() {
    const local = new FakeEngine()
    const cloud = new FakeEngine()
    store.set({ accounts: [account({ id: 'pro' }), account({ id: 'home', kind: 'api', order: 1 })], secrets: { pro: true, home: true }, cloud: CLOUD })
    return { ...setup({ engines: { local, cloud } }), local, cloud }
  }

  function reply(engine: FakeEngine, sessionId: string, text: string) {
    engine.emit({ type: 'session', sessionId })
    engine.emit({ type: 'text', text })
    engine.emit({ type: 'done', text: '' })
  }

  it('a task started again later continues its own session with the new message', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Bericht', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 'sess-t' })
    local.emit({ type: 'done', text: 'Entwurf steht.' })
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'done', session: { engine: 'local', sessionId: 'sess-t' } })
    runner.startTask(task.id, 'Kürzer bitte')
    await flush()
    expect(local.starts[1]).toMatchObject({ resume: 'sess-t', prompt: 'Kürzer bitte' })
  })

  it('a chat that moves between engines hands each session only what it missed', async () => {
    const { runner, local, cloud } = twoEngines()
    runner.send('main', 'Eins')
    await flush()
    reply(local, 'L1', 'Antwort eins')
    at(clock + 1000)
    local.ready = false
    runner.send('main', 'Zwei')
    await flush()
    expect(cloud.starts[0].resume).toBeUndefined()
    expect(cloud.starts[0].prompt).toContain('Antwort eins')
    reply(cloud, 'C1', 'Antwort zwei')
    at(clock + 1000)
    local.ready = true
    runner.send('main', 'Drei')
    await flush()
    const back = local.starts[1]
    expect(back.resume).toBe('L1')
    expect(back.prompt).toContain('Antwort zwei')
    expect(back.prompt).not.toContain('Antwort eins')
    expect(back.prompt.endsWith('Drei')).toBe(true)
  })

  it('a session that no longer exists is dropped and the chat starts fresh with its history', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Eins')
    await flush()
    reply(local, 'L1', 'Antwort eins')
    at(clock + 1000)
    local.gone.add('L1')
    runner.send('main', 'Zwei')
    await flush()
    await flush()
    expect(local.starts[1].resume).toBe('L1')
    expect(local.starts[2].resume).toBeUndefined()
    expect(local.starts[2].prompt).toContain('Antwort eins')
    expect(store.get().threads.main.sessions.local).toBeUndefined()
  })

  it('a cloud run in flight at restart reattaches to its cloud session', async () => {
    const { runner, local, cloud } = twoEngines()
    upsertJob({ id: 'jc', kind: 'chat', threadId: 'main', prompt: 'Hallo', state: 'running', engine: 'cloud', accountId: 'home', sessionId: 'sesn_1', checkpoint: 'cp', waitUntil: null, attempts: 1, origin: 'pc', createdAt: clock, updatedAt: clock })
    runner.recover()
    await flush()
    expect(local.starts).toHaveLength(0)
    expect(cloud.starts[0]).toMatchObject({ resume: 'sesn_1', attach: true, checkpoint: 'cp', prompt: continuePrompt() })
  })

  it('a chat interrupted by a limit keeps writing into the same reply', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Erzähl was')
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    local.emit({ type: 'text', text: 'Teil eins.' })
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    local.emit({ type: 'text', text: 'Teil zwei.' })
    local.emit({ type: 'done', text: '' })
    const replies = Object.values(store.get().messages).filter((m) => m.role === 'assistant')
    expect(replies).toHaveLength(1)
    expect(replies[0]).toMatchObject({ text: 'Teil eins.\n\nTeil zwei.', pending: false })
  })

  it('a message steered into a run that then hits a limit is sent again on resume', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Hallo')
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    runner.send('main', 'Und noch was')
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    expect(local.starts[1]).toMatchObject({ resume: 's', prompt: `${continuePrompt()}\n\nUnd noch was` })
    local.emit({ type: 'session', sessionId: 's' })
    expect(Object.values(store.get().jobs)[0].notes).toBeUndefined()
  })

  it('a task cancelled on another device stops its run here', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Lang', goal: 'Dauert' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    patchTask(task.id, { status: 'cancelled', cancelledAt: clock })
    runner.tick()
    expect(local.stopped).toBe(1)
    expect(Object.values(store.get().jobs)[0].state).toBe('done')
  })

  it('an approval answered on another device reaches the running run once', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Push', goal: 'Hochladen' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    local.emit({ type: 'approval', approval: { id: 'ap1', tool: 'Bash', label: 'bash', target: 'git push', detail: '', state: 'pending' } })
    const asked = Object.values(store.get().messages).find((m) => m.approval)!
    patchMessage(asked.id, { approval: { ...asked.approval!, state: 'allowed' } })
    runner.tick()
    runner.tick()
    expect(local.approvals).toEqual([['ap1', true]])
  })

  it('names the action and its target when it asks for an approval', async () => {
    const bodies: string[] = []
    const { runner, local } = setup({ notify: (_kind, _title, body) => bodies.push(body), text: (key, vars) => (key === 'action' ? `[${vars?.label}]` : key) })
    runner.startTask(createTask({ title: 'Push', goal: 'Hochladen' }).id)
    await flush()
    local.emit({ type: 'approval', approval: approvalFor('ap1', 'Bash', { command: 'git push' }) })
    local.emit({ type: 'approval', approval: approvalFor('ap2', 'mcp__ensemble__notify', { title: 'Hallo' }) })
    expect(bodies).toEqual(['[bash]: git push', '[app.notify]'])
  })

  it('a job relayed from the phone runs on the PC that claims it and is dropped by the PC that does not', async () => {
    const claims: string[] = []
    let won = true
    const { runner, local } = setup({ claim: async (key) => (claims.push(key), won) })
    const relayed = (id: string) => upsertJob({ id, kind: 'task', threadId: 'main', taskId: createTask({ title: id, goal: 'x' }).id, prompt: '', state: 'pending', waitUntil: null, attempts: 0, origin: 'phone', target: 'pc', createdAt: clock, updatedAt: clock })
    relayed('j1')
    runner.tick()
    await flush()
    expect(claims).toEqual(['job-j1'])
    expect(local.starts).toHaveLength(1)
    expect(store.get().jobs.j1.holder).toBe('pc')
    won = false
    relayed('j2')
    runner.tick()
    await flush()
    expect(store.get().jobs.j2).toBeUndefined()
    expect(local.starts).toHaveLength(1)
  })

  it('the phone takes back a job no PC picked up, runs it in the cloud and never relays it again', async () => {
    const cloud = new FakeEngine()
    const pc = { id: 'pc', name: 'PC', kind: 'desktop' as const, seenAt: clock, freeSubscription: true }
    store.set({ deviceId: 'phone', accounts: [account({ id: 'home', kind: 'api' })], secrets: { home: true }, cloud: CLOUD, devices: { pc } })
    const claims: string[] = []
    const { runner } = setup({ platform: 'android', engines: { cloud }, claim: async (key) => (claims.push(key), true) })
    runner.send('main', 'Hallo')
    await flush()
    const id = Object.keys(store.get().jobs)[0]
    expect(store.get().jobs[id].target).toBe('pc')
    at(clock + 60_000)
    runner.tick()
    await flush()
    expect(claims).toEqual([])
    at(clock + 2 * 60_000)
    runner.tick()
    await flush()
    expect(claims).toEqual([`job-${id}`])
    expect(cloud.starts).toHaveLength(1)
    expect(store.get().jobs[id]).toMatchObject({ holder: 'phone', state: 'running' })
    expect(store.get().jobs[id].target).toBeUndefined()
    store.set({ devices: { pc: { ...pc, seenAt: clock } } })
    cloud.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    expect(store.get().jobs[id]).toMatchObject({ state: 'waiting' })
    expect(store.get().jobs[id].target).toBeUndefined()
  })

  it('the phone leaves a relayed job alone once a PC holds it', async () => {
    const cloud = new FakeEngine()
    store.set({ deviceId: 'phone', accounts: [account({ id: 'home', kind: 'api' })], secrets: { home: true }, cloud: CLOUD, devices: { pc: { id: 'pc', name: 'PC', kind: 'desktop', seenAt: clock, freeSubscription: true } } })
    const { runner } = setup({ platform: 'android', engines: { cloud }, claim: async () => false })
    runner.send('main', 'Hallo')
    await flush()
    at(clock + 5 * 60_000)
    runner.tick()
    await flush()
    expect(cloud.starts).toHaveLength(0)
    expect(Object.values(store.get().jobs)[0]).toMatchObject({ target: 'pc', state: 'pending' })
  })
})
