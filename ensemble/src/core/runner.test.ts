import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialState, store } from './store'
import { cloudBubbleId, planExecution, Runner, SessionGone, type CloudView, type EngineAdapter, type EngineStart, type Plan, type PlanContext, type RunnerDeps } from './runner'
import { account, login, usage } from './testkit'
import { approvalFor } from './activity'
import { addPlan } from './plan/actions'
import { appendMessage, createTask, patchMessage, patchSettings, patchTask, upsertJob, upsertRoutine, upsertThread } from './actions'
import { mainThread } from './defaults'
import { continuePrompt, handOverPrompt, verifyPrompt, voicePrompt } from './prompts'
import type { CloudJob, RunResult } from './cloud/protocol'
import type { Device, RunEvent, Routine, ToolCall, WorkWhere } from './types'

const HOUR = 3_600_000
let clock = new Date('2026-12-11T10:00:00').getTime()

class FakeEngine implements EngineAdapter {
  starts: EngineStart[] = []
  emits: ((e: RunEvent) => void)[] = []
  tools: ((call: ToolCall) => Promise<string>)[] = []
  steered: string[] = []
  approvals: [string, boolean][] = []
  gone = new Set<string>()
  ready = true
  stopped = 0
  available() {
    return this.ready
  }
  async start(req: EngineStart, emit: (e: RunEvent) => void, onTool: (call: ToolCall) => Promise<string>) {
    this.starts.push(req)
    this.tools.push(onTool)
    if (req.resume && this.gone.has(req.resume)) throw new SessionGone()
    this.emits.push(emit)
    return { steer: (t: string) => this.steered.push(t), stop: () => this.stopped++, approve: (id: string, allow: boolean) => this.approvals.push([id, allow]) }
  }
  emit(e: RunEvent, i = this.emits.length - 1) {
    this.emits[i](e)
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const pauses = () => Object.values(store.get().messages).filter((m) => m.kind === 'limit').map((m) => m.text)
const cloudPro = () => account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 5 } })
const CLOUD_SECRETS = { pro: true, 'routine:pro': true }

function cloudJob(req: EngineStart, run: string): CloudJob {
  return { id: req.jobId, run, kind: req.kind, title: req.title, prompt: req.prompt, system: req.system, threadId: req.threadId, taskId: req.taskId, routineId: req.routineId, origin: req.origin, createdAt: req.createdAt }
}

function cloudAnswer(runner: Runner, cloud: FakeEngine, run: string, text: string, i = cloud.starts.length - 1, status: RunResult['status'] = 'done') {
  cloud.emit({ type: 'session', sessionId: run }, i)
  const job = cloudJob(cloud.starts[i], run)
  runner.cloudResult(job, { status, text, at: clock }, { run, account: cloud.starts[i].account.id, device: 'pc', firedAt: clock, keepAliveMin: 10 })
  runner.cloudSettled(job.id, run, status)
}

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

describe('ChatGPT as executor', () => {
  const gpt = () => account({ id: 'gpt', kind: 'chatgpt', order: 2 })
  beforeEach(() => store.set((s) => ({ accounts: [...s.accounts, gpt()], chatgpt: ['gpt'] })))

  it('gives a local run a free ChatGPT account to execute', async () => {
    const { runner, local } = setup()
    runner.startTask(createTask({ title: 'Bericht', goal: 'Schreiben' }).id)
    await flush()
    expect(local.starts[0].account.id).toBe('pro')
    expect(local.starts[0].executor?.id).toBe('gpt')
  })

  it('lets Claude finish alone when ChatGPT hits its limit', async () => {
    const { runner, local } = setup()
    runner.startTask(createTask({ title: 'Bericht', goal: 'Schreiben' }).id)
    await flush()
    local.emit({ type: 'session', sessionId: 'sess-1' })
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR, account: 'gpt' })
    await flush()
    expect(store.get().usage.gpt.blockedUntil).toBe(clock + HOUR)
    expect(store.get().usage.pro?.blockedUntil ?? null).toBeNull()
    expect(local.starts[1]).toMatchObject({ resume: 'sess-1', prompt: continuePrompt(), account: { id: 'pro' }, executor: null })
  })

  it('waits for ChatGPT when the setting says so', async () => {
    patchSettings({ executorFallback: 'wait' })
    const { runner, local } = setup()
    const task = createTask({ title: 'Bericht', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 'sess-1' })
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR, account: 'gpt' })
    await flush()
    expect(local.starts).toHaveLength(1)
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'waiting', waitUntil: clock + HOUR })
    clock += HOUR
    runner.tick()
    await flush()
    expect(local.starts[1]).toMatchObject({ resume: 'sess-1', executor: { id: 'gpt' } })
  })

  it('lets Claude go on alone when the ChatGPT login is gone', async () => {
    const checked: string[] = []
    const { runner, local } = setup({ recheck: async (id) => void checked.push(id) })
    runner.startTask(createTask({ title: 'Bericht', goal: 'Schreiben' }).id)
    await flush()
    local.emit({ type: 'session', sessionId: 'sess-1' })
    local.emit({ type: 'executor-lost', account: 'gpt', error: 'login' })
    expect(local.stopped).toBe(1)
    await flush()
    expect(checked).toEqual(['gpt'])
    expect(store.get().usage.gpt).toMatchObject({ error: 'login', errorUntil: clock + 60_000 })
    expect(store.get().usage.pro?.error ?? null).toBeNull()
    expect(local.starts[1]).toMatchObject({ resume: 'sess-1', account: { id: 'pro' }, executor: null })
  })

  it('keeps the ChatGPT limits it is told about during a run', async () => {
    const { runner, local } = setup()
    runner.startTask(createTask({ title: 'Bericht', goal: 'Schreiben' }).id)
    await flush()
    local.emit({ type: 'usage', account: 'gpt', snapshot: { five_hour: { utilization: 42, resets_at: new Date(clock + HOUR).toISOString() } } })
    expect(store.get().usage.gpt.fiveHour).toEqual({ utilization: 42, resetsAt: clock + HOUR })
  })
})

describe('files', () => {
  const photo = { id: 'f1', name: 'Foto.jpg', type: 'image/jpeg', size: 3 }
  const plan = { id: 'f2', name: 'Plan.pdf', type: 'application/pdf', size: 4 }
  const HEAD = 'Angehängte Dateien (mit Read öffnen, auch Bilder und PDFs):'
  const place = async (text: string, engine: string) => text.replace(/<uploads\/([^>]+)>/g, `${engine}:$1`)
  const jobs = () => Object.values(store.get().jobs)

  beforeEach(() => upsertThread(mainThread(clock, 'Ensemble')))

  function slow() {
    const gates: { open: () => void; fail: (e: Error) => void }[] = []
    const fetching = (text: string, engine: string) =>
      new Promise<string>((resolve, reject) => gates.push({ open: () => void place(text, engine).then(resolve), fail: reject }))
    return { gates, place: (text: string, engine: string) => (text.includes('<uploads/') ? fetching(text, engine) : place(text, engine)) }
  }

  async function chatting(over: Partial<RunnerDeps>) {
    const all = setup(over)
    all.runner.send('main', 'Hallo')
    await flush()
    all.local.emit({ type: 'session', sessionId: 's' })
    return all
  }

  it('a photo sent in the chat shows in the message and reaches Claude where the run can open it', async () => {
    const { runner, local } = setup({ place })
    runner.send('main', '', false, [photo])
    await flush()
    expect(Object.values(store.get().messages)).toMatchObject([{ role: 'user', text: '', files: [photo] }])
    expect(local.starts[0].prompt).toBe(`${HEAD}\n- local:f1/Foto.jpg`)
    expect(jobs()[0].prompt).toContain('<uploads/f1/Foto.jpg>')
  })

  it('a file sent into a running chat is fetched first, and what comes after it stays after it', async () => {
    const { gates, place } = slow()
    const { runner, local } = await chatting({ place })
    runner.send('main', 'Schau', false, [photo])
    runner.send('main', 'Und beeil dich')
    await flush()
    expect(local.steered).toEqual([])
    gates[0].open()
    await flush()
    expect(local.steered).toEqual([`Schau\n\n${HEAD}\n- local:f1/Foto.jpg`, 'Und beeil dich'])
    expect(jobs()[0].notes).toBeUndefined()
    runner.send('main', 'Danke')
    expect(local.steered[2]).toBe('Danke')
  })

  it('a file still on its way when the answer is done starts a new turn with it', async () => {
    const { gates, place } = slow()
    const { runner, local } = await chatting({ place })
    runner.send('main', 'Schau', false, [photo])
    await flush()
    local.emit({ type: 'done', text: 'Hallo!' })
    await flush()
    gates[0].open()
    gates[1].open()
    await flush()
    expect(local.steered).toEqual([])
    expect(local.starts).toHaveLength(2)
    expect(local.starts[1]).toMatchObject({ resume: 's', prompt: `Schau\n\n${HEAD}\n- local:f1/Foto.jpg` })
    expect(jobs().filter((j) => j.state === 'running')).toHaveLength(1)
  })

  it('a file still on its way when a limit hits is sent once, on resume', async () => {
    const { gates, place } = slow()
    const { runner, local } = await chatting({ place })
    runner.send('main', 'Schau', false, [photo])
    await flush()
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    for (const gate of gates) gate.open()
    await flush()
    expect(local.steered).toEqual([])
    expect(local.starts[1].prompt).toBe(`${continuePrompt()}\n\nSchau\n\n${HEAD}\n- local:f1/Foto.jpg`)
  })

  it('a file that cannot be fetched right now is tried again', async () => {
    const { gates, place } = slow()
    const { runner, local } = await chatting({ place })
    runner.send('main', 'Schau', false, [photo])
    await flush()
    gates[0].fail(new Error('offline'))
    await flush()
    expect(local.steered).toEqual([])
    runner.tick()
    await flush()
    gates[1].open()
    await flush()
    expect(local.steered).toEqual([`Schau\n\n${HEAD}\n- local:f1/Foto.jpg`])
  })

  it('a run whose files cannot be fetched waits and starts again later', async () => {
    let online = false
    const { runner, local } = setup({ place: async (text, engine) => (online ? place(text, engine) : Promise.reject(new Error('offline'))) })
    runner.send('main', 'Schau', false, [photo])
    await flush()
    expect(local.starts).toHaveLength(0)
    expect(jobs()[0]).toMatchObject({ state: 'waiting' })
    online = true
    clock += 60_000
    runner.tick()
    await flush()
    expect(local.starts[0].prompt).toContain('local:f1/Foto.jpg')
  })

  it('files given with a task are listed for Claude, later ones join the task', async () => {
    const { runner, local } = setup({ place })
    const task = createTask({ title: 'Angebot', goal: 'Prüfen', files: [photo] })
    runner.startTask(task.id)
    await flush()
    expect(local.starts[0].prompt).toContain(`Ziel: Prüfen\n\n${HEAD}\n- local:f1/Foto.jpg`)
    local.emit({ type: 'session', sessionId: 's' })
    runner.startTask(task.id, 'Und das hier', [plan])
    await flush()
    expect(store.get().tasks[task.id].files).toEqual([photo, plan])
    expect(local.steered).toEqual([`Und das hier\n\n${HEAD}\n- local:f2/Plan.pdf`])
  })

  it('a finished task restarted with a new file names each file once', async () => {
    const { runner, local } = setup({ place })
    const task = createTask({ title: 'Angebot', goal: 'Prüfen', status: 'done', files: [photo] })
    runner.startTask(task.id, 'Nimm die neue Fassung', [plan])
    await flush()
    const { prompt } = local.starts[0]
    expect(prompt).toContain(`Ziel: Prüfen\n\n${HEAD}\n- local:f1/Foto.jpg\n\n`)
    expect(prompt.endsWith(`Neue Nachricht dazu: Nimm die neue Fassung\n\n${HEAD}\n- local:f2/Plan.pdf`)).toBe(true)
    expect(prompt.match(/Plan\.pdf/g)).toHaveLength(1)
  })

  it('what is added to a saved task before its first start becomes part of the goal', async () => {
    const { runner, local } = setup({ place })
    const task = createTask({ title: 'Angebot', goal: 'Prüfen', status: 'saved', files: [photo] })
    runner.startTask(task.id, 'Bis Freitag', [plan])
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ goal: 'Prüfen\n\nBis Freitag', files: [photo, plan] })
    const { prompt } = local.starts[0]
    expect(prompt).toContain(`Ziel: Prüfen\n\nBis Freitag\n\n${HEAD}\n- local:f1/Foto.jpg\n- local:f2/Plan.pdf\n\n`)
    expect(prompt).not.toContain('Neue Nachricht')
  })

  it('a file sent while a task goes into its check goes along with the check', async () => {
    const { gates, place } = slow()
    const { runner, local } = setup({ place })
    const task = createTask({ title: 'Angebot', goal: 'Prüfen' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    runner.startTask(task.id, 'Schau', [photo])
    await flush()
    local.emit({ type: 'done', text: 'Fertig.' })
    await flush()
    for (const gate of gates) gate.open()
    await flush()
    expect(local.steered).toEqual([])
    expect(local.starts[1]).toMatchObject({ resume: 's' })
    expect(local.starts[1].prompt).toBe(`${verifyPrompt()}\n\nSchau\n\n${HEAD}\n- local:f1/Foto.jpg`)
  })

  it('a new session learns which files came with the messages before', async () => {
    const { runner, local } = setup({ place })
    appendMessage({ threadId: 'main', role: 'user', text: 'Mein Garten', files: [photo], createdAt: clock - HOUR })
    appendMessage({ threadId: 'main', role: 'user', text: '', files: [plan], createdAt: clock - HOUR + 1 })
    runner.send('main', 'Was wächst da?')
    await flush()
    expect(local.starts[0].prompt).toContain('Mensch: Mein Garten [local:f1/Foto.jpg]\nMensch: [local:f2/Plan.pdf]')
  })

  it('a task Claude creates from the chat takes the files of that message along, and others it names', async () => {
    const { runner, local } = setup({ place })
    const old = { id: 'f3', name: 'Skizze.png', type: 'image/png', size: 5 }
    appendMessage({ threadId: 'main', role: 'user', text: 'Skizze', files: [old, { ...old, id: 'f4', name: 'Anderes.png' }], createdAt: clock - HOUR })
    runner.send('main', 'Mach daraus eine Aufgabe', false, [photo])
    await flush()
    clock += 1000
    await local.tools[0]({ name: 'create_task', input: { title: 'Garten', goal: 'Plan nach Skizze.png zeichnen', start: false }, threadId: 'main' })
    expect(Object.values(store.get().tasks)[0].files).toEqual([photo, old])
  })

  it('a task from a message without files gets none', async () => {
    const { runner, local } = setup({ place })
    appendMessage({ threadId: 'main', role: 'user', text: 'Skizze', files: [photo], createdAt: clock - HOUR })
    runner.send('main', 'Und kauf Milch ein')
    await flush()
    await local.tools[0]({ name: 'create_task', input: { title: 'Milch', goal: 'Einkaufsliste', start: false }, threadId: 'main' })
    expect(Object.values(store.get().tasks)[0].files).toBeUndefined()
  })

  it('a run cancelled while its files are on the way never starts', async () => {
    const { gates, place } = slow()
    const { runner, local } = setup({ place })
    const task = createTask({ title: 'Angebot', goal: 'Prüfen', files: [photo] })
    runner.startTask(task.id)
    await flush()
    runner.cancel(task.id)
    gates[0].open()
    await flush()
    expect(local.starts).toHaveLength(0)
    expect(store.get().tasks[task.id].status).toBe('cancelled')
  })

  it('a note is never cut because it starts like the one before', async () => {
    store.set({ usage: { pro: usage({ blockedUntil: clock + HOUR }), max: usage({ blockedUntil: clock + HOUR }) } })
    const { gates, place } = slow()
    const { runner, local } = setup({ place })
    runner.send('main', 'Hallo')
    await flush()
    runner.send('main', 'Schau')
    clock += 2 * HOUR
    runner.tick()
    await flush()
    local.emit({ type: 'session', sessionId: 's' })
    runner.send('main', 'Schau mal', false, [photo])
    local.emit({ type: 'session', sessionId: 's' })
    gates[0].open()
    await flush()
    expect(local.steered).toEqual([`Schau mal\n\n${HEAD}\n- local:f1/Foto.jpg`])
  })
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

  it('a rejected login pauses the account and moves the job to the next one', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Mails', goal: 'Sortieren' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'error', message: 'Not logged in', account: 'authentication_failed' })
    await flush()
    expect(store.get().usage.pro).toMatchObject({ error: 'authentication_failed', errorUntil: clock + 60_000 })
    expect(local.starts[1].account.id).toBe('max')
    expect(store.get().tasks[task.id].status).toBe('running')
  })

  it('a rejected login with no other account is tried again by itself, and the chat says so once', async () => {
    patchSettings({ verifyTasks: false })
    store.set({ accounts: [account({ id: 'pro' })] })
    const { runner, local } = setup()
    const task = createTask({ title: 'Mails', goal: 'Sortieren' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 'sess-1' })
    const refuse = async () => {
      local.emit({ type: 'error', message: 'Not logged in', account: 'authentication_failed' })
      await flush()
    }
    const later = async (min: number) => {
      clock += min * 60_000
      runner.tick()
      await flush()
    }
    await refuse()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'waiting', waitUntil: clock + 60_000 })
    await later(1)
    expect(local.starts[1]).toMatchObject({ resume: 'sess-1', prompt: continuePrompt(), account: { id: 'pro' } })
    await refuse()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'waiting', waitUntil: clock + 5 * 60_000 })
    expect(pauses()).toEqual(['retry'])
    await later(5)
    local.emit({ type: 'done', text: 'Sortiert' })
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'done', summary: 'Sortiert' })
    expect(store.get().usage.pro.error).toBeNull()
  })

  it('a login that has ended asks for a new sign-in, and the work goes on right after it', async () => {
    store.set({ accounts: [account({ id: 'pro', email: 'alex@example.test' })], secrets: {}, logins: [login()] })
    const { runner, local } = setup({ recheck: async () => store.set({ logins: [login({ ended: true })] }) })
    const task = createTask({ title: 'Mails', goal: 'Sortieren' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'error', message: 'Login expired', account: 'authentication_failed' })
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'waiting', waitUntil: null })
    expect(pauses()).toEqual(['accounts'])
    runner.wake()
    await flush()
    expect(local.starts).toHaveLength(1)
    store.set({ logins: [login()], usage: {} })
    runner.wake()
    await flush()
    expect(local.starts[1]).toMatchObject({ account: { id: 'pro' } })
    expect(pauses()).toEqual(['accounts'])
  })

  it('a waiting job changes its notice instead of adding one when the reason changes', async () => {
    store.set({ accounts: [account({ id: 'pro', email: 'alex@example.test' })], secrets: {}, logins: [login()], usage: { pro: usage({ blockedUntil: clock + HOUR }) } })
    const { runner } = setup()
    runner.startTask(createTask({ title: 'Mails', goal: 'Sortieren' }).id)
    await flush()
    expect(pauses()).toEqual(['limits'])
    store.set({ logins: [] })
    clock += HOUR
    runner.tick()
    await flush()
    expect(pauses()).toEqual(['accounts'])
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

  it('what only Claude needs to know stays out of the chat', async () => {
    const { runner, local } = setup()
    runner.send('main', 'Erklär mir das', false, [], 'Höchstens 120 Wörter.')
    await flush()
    expect(local.starts[0].prompt).toBe('Erklär mir das\n\nHöchstens 120 Wörter.')
    expect(Object.values(store.get().messages).filter((m) => m.role === 'user').map((m) => m.text)).toEqual(['Erklär mir das'])
  })

  it('a spoken message asks for a spoken answer and later ones steer the same run', async () => {
    const { runner, local } = setup()
    const id = runner.send('main', 'Wie wird das Wetter?', true)
    await flush()
    expect(store.get().jobs[id].voice).toBe(true)
    expect(Object.values(store.get().messages).find((m) => m.role === 'user')).toMatchObject({ text: 'Wie wird das Wetter?', voice: true })
    expect(local.starts[0].prompt.endsWith(`Wie wird das Wetter?\n\n${voicePrompt()}`)).toBe(true)
    expect(runner.send('main', 'Und morgen?', true)).toBe(id)
    expect(local.steered).toEqual(['Und morgen?'])
  })

  it('a spoken message steered into a typed chat asks for a spoken answer from then on', async () => {
    const { runner, local } = setup()
    const id = runner.send('main', 'Hallo')
    await flush()
    expect(local.starts[0].prompt).not.toContain(voicePrompt())
    expect(store.get().jobs[id].voice).toBeUndefined()
    expect(runner.send('main', 'Erzähl weiter', true)).toBe(id)
    expect(local.steered).toEqual([`Erzähl weiter\n\n${voicePrompt()}`])
    expect(store.get().jobs[id].voice).toBe(true)
    local.emit({ type: 'session', sessionId: 's' })
    local.emit({ type: 'limit-hit', resetsAt: clock + HOUR })
    await flush()
    expect(local.starts[1].prompt.endsWith(voicePrompt())).toBe(true)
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

  it('the weekly planning answers in the chat and reports as part of the plan', async () => {
    const { runner, local, notes } = setup()
    upsertRoutine({ id: 'week', title: 'Wochenplanung', prompt: 'alt', builtin: 'week', runOn: 'pc', enabled: true, threadId: 'main', lastRunAt: null, createdAt: clock, updatedAt: clock, schedule: { type: 'daily', time: '18:00', days: [0] } })
    runner.runRoutine('week')
    await flush()
    expect(local.starts[0].prompt).toContain('kommende Woche')
    local.emit({ type: 'done', text: 'Deine Woche steht.' })
    await flush()
    expect(Object.values(store.get().messages).at(-1)).toMatchObject({ role: 'assistant', text: 'Deine Woche steht.' })
    expect(notes).toEqual(['plan'])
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

  it('the cloud runs only on a subscription that has cloud access here', async () => {
    const cloud = new FakeEngine()
    store.set({ deviceId: 'phone', accounts: [account({ id: 'max' }), account({ id: 'key', kind: 'api', order: 1 }), { ...cloudPro(), order: 2 }], secrets: { max: true, key: true, ...CLOUD_SECRETS } })
    const { runner } = setup({ platform: 'android', engines: { cloud } })
    runner.send('main', 'Hallo')
    await flush()
    expect(cloud.starts[0].account.id).toBe('pro')
    expect(cloud.starts[0].secret).toBeNull()
  })
})

describe('runner continuity', () => {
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
    store.set({ accounts: [cloudPro()], secrets: CLOUD_SECRETS })
    return { ...setup({ engines: { local, cloud } }), local, cloud }
  }

  function reply(engine: FakeEngine, sessionId: string, text: string) {
    engine.emit({ type: 'session', sessionId })
    engine.emit({ type: 'text', text })
    engine.emit({ type: 'done', text: '' })
  }

  it('a task started again later continues its own session with the new message', async () => {
    patchSettings({ verifyTasks: false })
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
    cloudAnswer(runner, cloud, 'C1', 'Antwort zwei')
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
    upsertJob({ id: 'jc', kind: 'chat', threadId: 'main', prompt: 'Hallo', state: 'running', engine: 'cloud', accountId: 'pro', sessionId: 'r1', cloud: { run: 'r1', account: 'pro' }, waitUntil: null, attempts: 1, origin: 'pc', createdAt: clock, updatedAt: clock })
    runner.recover()
    await flush()
    expect(local.starts).toHaveLength(0)
    expect(cloud.starts[0]).toMatchObject({ resume: 'r1', attach: true, account: { id: 'pro' } })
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
    store.set({ deviceId: 'phone', accounts: [cloudPro()], secrets: CLOUD_SECRETS, devices: { pc } })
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
    at(clock + 5 * 60_000)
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
    store.set({ deviceId: 'phone', accounts: [cloudPro()], secrets: CLOUD_SECRETS, devices: { pc: { id: 'pc', name: 'PC', kind: 'desktop', seenAt: clock, freeSubscription: true } } })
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

describe('where work runs', () => {
  const ctx = (over: Partial<PlanContext>): PlanContext => ({
    accounts: [cloudPro()],
    usage: {},
    distribution: 'subscriptions-first',
    now: clock,
    usable: () => true,
    warm: () => false,
    standIn: true,
    recentRuns: {},
    engines: ['local', 'cloud'],
    where: 'auto',
    relayable: true,
    pcOnline: false,
    platform: 'desktop',
    ...over,
  })
  const outcome = (p: Plan) => ('relay' in p ? 'relay' : 'engine' in p ? p.engine : 'wait')

  it.each<[Device['kind'], WorkWhere, PlanContext['engines'], boolean, string]>([
    ['desktop', 'auto', ['local', 'cloud'], false, 'local'],
    ['desktop', 'auto', ['cloud'], false, 'cloud'],
    ['desktop', 'pc', ['cloud'], false, 'wait'],
    ['desktop', 'cloud', ['local', 'cloud'], false, 'cloud'],
    ['android', 'auto', ['cloud'], true, 'relay'],
    ['android', 'auto', ['cloud'], false, 'cloud'],
    ['android', 'pc', ['cloud'], false, 'relay'],
    ['android', 'cloud', ['cloud'], true, 'cloud'],
  ])('%s, %s, engines %j, PC online %s: %s', (platform, where, engines, pcOnline, expected) => {
    expect(outcome(planExecution(ctx({ platform, where, engines, pcOnline })))).toBe(expected)
  })

  it('the phone keeps a job it took back from the PC and runs it in the cloud', () => {
    expect(outcome(planExecution(ctx({ platform: 'android', pcOnline: true, relayable: false, engines: ['cloud'] })))).toBe('cloud')
  })

  it('a subscription at its limit on the PC is at its limit in the cloud too', () => {
    const blocked = { pro: usage({ blockedUntil: clock + HOUR }) }
    expect(planExecution(ctx({ usage: blocked }))).toEqual({ waitUntil: clock + HOUR, reason: 'limits' })
  })

  it('ChatGPT takes over in the cloud when Claude is at its limit, unless it shall not', () => {
    const accounts = [cloudPro(), account({ id: 'gpt', kind: 'chatgpt', order: 1, cloud: { testedAt: 1 } })]
    const blocked = { pro: usage({ blockedUntil: clock + HOUR }) }
    expect(planExecution(ctx({ accounts }))).toMatchObject({ engine: 'local', account: { id: 'pro' } })
    expect(planExecution(ctx({ accounts, usage: blocked }))).toMatchObject({ engine: 'cloud', account: { id: 'gpt' } })
    expect(planExecution(ctx({ accounts, usage: blocked, standIn: false }))).toEqual({ waitUntil: clock + HOUR, reason: 'limits' })
    expect(planExecution(ctx({ accounts, usage: blocked, where: 'pc' }))).toEqual({ waitUntil: clock + HOUR, reason: 'limits' })
  })
})

describe('cloud work', () => {
  const at = (t: number) => vi.setSystemTime((clock = t))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(clock)
    upsertThread(mainThread(clock, 'Ensemble'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function phone(over: Partial<RunnerDeps> = {}) {
    const cloud = new FakeEngine()
    store.set({ deviceId: 'phone', accounts: [cloudPro()], secrets: CLOUD_SECRETS })
    return { ...setup({ platform: 'android', engines: { cloud }, ...over }), cloud }
  }

  function pc(over: Partial<RunnerDeps> = {}) {
    const local = new FakeEngine()
    const cloud = new FakeEngine()
    store.set({ accounts: [cloudPro()], secrets: CLOUD_SECRETS })
    return { ...setup({ engines: { local, cloud }, ...over }), local, cloud }
  }

  it('a finished task is checked once in the same session before it counts as done', async () => {
    const { runner, local, notes } = setup()
    const task = createTask({ title: 'Bericht', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's1' })
    local.emit({ type: 'done', text: 'Entwurf steht.' })
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'running', summary: 'Entwurf steht.' })
    expect(store.get().tasks[task.id].steps.at(-1)).toMatchObject({ label: 'checking', status: 'running' })
    expect(local.starts[1]).toMatchObject({ resume: 's1', prompt: verifyPrompt() })
    expect(notes).not.toContain('done')
    local.emit({ type: 'session', sessionId: 's1' })
    local.emit({ type: 'done', text: 'Geprüft, eine Quelle ergänzt.' })
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'done', summary: 'Geprüft, eine Quelle ergänzt.' })
    expect(store.get().tasks[task.id].steps.at(-1)).toMatchObject({ label: 'checked', status: 'done' })
    expect(local.starts).toHaveLength(2)
    expect(notes).toContain('done')
  })

  it('a passed check keeps the summary that was there', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Bericht', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's1' })
    local.emit({ type: 'done', text: 'Bericht steht.\n\nEr liegt unter Ensemble/Bericht.' })
    await flush()
    local.emit({ type: 'session', sessionId: 's1' })
    local.emit({ type: 'text', text: 'PASS', delta: true })
    expect(store.get().live[local.starts[1].jobId]?.text ?? '').toBe('')
    local.emit({ type: 'text', text: '**PASST.**' })
    local.emit({ type: 'done', text: '**PASST.**' })
    await flush()
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'done', summary: 'Bericht steht.\n\nEr liegt unter Ensemble/Bericht.' })
    expect(Object.values(store.get().messages).find((m) => m.kind === 'task-update')?.text).toBe('Bericht steht.')
  })

  it('tasks think with the main model, chats answer with the chat model', async () => {
    patchSettings({ model: 'claude-fable-5-2', chatModel: 'claude-haiku-5-5' })
    const { runner, local } = setup()
    runner.startTask(createTask({ title: 'Plan', goal: 'Planen' }).id)
    runner.send('main', 'Hallo')
    await flush()
    expect(local.starts.map((s) => s.model)).toEqual(['claude-fable-5-2', 'claude-haiku-5-5'])
  })

  it('settings that still name Opus 5.5 or Sonnet 5.5 run on Opus 5.6 and Sonnet 5.6', async () => {
    patchSettings({ model: 'claude-opus-5-5', chatModel: 'claude-sonnet-5-5' })
    const { runner, local } = setup()
    runner.startTask(createTask({ title: 'Plan', goal: 'Planen' }).id)
    runner.send('main', 'Hallo')
    await flush()
    expect(local.starts.map((s) => s.model)).toEqual(['claude-opus-5-6', 'claude-sonnet-5-6'])
  })

  it('a second message to a cloud chat waits for the first answer, then continues in the same run', async () => {
    const { runner, cloud } = phone()
    runner.send('main', 'Eins')
    await flush()
    cloud.emit({ type: 'session', sessionId: 'r1' })
    at(clock + 1000)
    runner.send('main', 'Zwei')
    await flush()
    expect(cloud.steered).toEqual([])
    expect(cloud.starts).toHaveLength(1)
    at(clock + 1000)
    cloudAnswer(runner, cloud, 'r1', 'Antwort eins', 0)
    await flush()
    await flush()
    expect(store.get().messages[cloudBubbleId(cloud.starts[0].jobId)]).toMatchObject({ text: 'Antwort eins', pending: false })
    expect(cloud.starts[1]).toMatchObject({ resume: 'r1', prompt: 'Zwei' })
  })

  it('notes the cloud never saw before it finished start the task again with them', async () => {
    const { runner, cloud } = phone()
    const task = createTask({ title: 'Brief', goal: 'Schreiben' })
    runner.startTask(task.id)
    await flush()
    cloud.emit({ type: 'session', sessionId: 'r1' })
    runner.startTask(task.id, 'Und kürzer')
    expect(cloud.steered).toEqual(['Und kürzer'])
    const job = cloudJob(cloud.starts[0], 'r1')
    runner.cloudResult(job, { status: 'done', text: 'Fertig.', at: clock }, null)
    runner.cloudSettled(job.id, 'r1', 'done', ['Und kürzer'])
    await flush()
    expect(cloud.starts[1]).toMatchObject({ resume: 'r1', prompt: 'Und kürzer' })
  })

  it('a lost cloud run is tried once more from scratch, then the task fails with the session link', async () => {
    const { runner, cloud } = phone({ text: (key, vars) => (vars?.url ? `${key} ${vars.url}` : key) })
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    await flush()
    const jobId = cloud.starts[0].jobId
    cloud.emit({ type: 'session', sessionId: 'r1', url: 'https://claude.ai/code/s1' })
    expect(runner.cloudLost(jobId, 'r1')).toBe(true)
    await flush()
    expect(cloud.starts[1]).toMatchObject({ jobId })
    expect(cloud.starts[1].resume).toBeUndefined()
    cloud.emit({ type: 'session', sessionId: 'r2', url: 'https://claude.ai/code/s2' })
    runner.cloudLost(jobId, 'r2')
    await flush()
    expect(cloud.starts).toHaveLength(2)
    expect(store.get().tasks[task.id]).toMatchObject({ status: 'failed', summary: 'cloudLost https://claude.ai/code/s2' })
    expect(store.get().jobs[jobId].state).toBe('failed')
  })

  it('a lost run reported twice is still tried only once more', async () => {
    const { runner, cloud } = phone()
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    await flush()
    const jobId = cloud.starts[0].jobId
    cloud.emit({ type: 'session', sessionId: 'r1' })
    runner.cloudLost(jobId, 'r1')
    runner.cloudLost(jobId, 'r1')
    await flush()
    runner.cloudLost(jobId, 'r1')
    await flush()
    expect(cloud.starts).toHaveLength(2)
    expect(store.get().jobs[jobId].state).toBe('running')
    expect(store.get().tasks[task.id].status).toBe('running')
  })

  it('takes over a task, a routine and a chat that another device lost in the cloud, each once', async () => {
    const { runner, cloud } = phone({ text: (key, vars) => (vars?.url ? `${key} ${vars.url}` : key) })
    const lost = (over: Partial<CloudJob>): CloudJob => ({ id: 'j-pc', run: 'r9', kind: 'task', title: '', prompt: 'Mach es', system: '', threadId: 'main', origin: 'pc', createdAt: clock - HOUR, ...over })
    const task = createTask({ title: 'Recherche', goal: 'Flüge', status: 'running' })
    const done = createTask({ title: 'Erledigt', goal: 'Schon fertig', status: 'done' })
    upsertRoutine({ id: 'r', title: 'Backup', prompt: 'Sichern', runOn: 'auto', enabled: true, threadId: 'main', lastRunAt: clock - HOUR, createdAt: clock, updatedAt: clock, schedule: { type: 'daily', time: '22:00', days: [1, 2, 3, 4, 5] } })
    appendMessage({ id: cloudBubbleId('j-chat'), threadId: 'main', role: 'assistant', text: '', pending: true, jobId: 'j-chat' })
    for (let i = 0; i < 2; i++) {
      expect(runner.cloudTakeOver(lost({ taskId: task.id }), 'https://claude.ai/code/s9')).toBe(true)
      expect(runner.cloudTakeOver(lost({ id: 'j-done', taskId: done.id }), null)).toBe(true)
      expect(runner.cloudTakeOver(lost({ id: 'j-r', kind: 'routine', routineId: 'r' }), null)).toBe(true)
      expect(runner.cloudTakeOver(lost({ id: 'j-chat', kind: 'chat' }), 'https://claude.ai/code/s9')).toBe(true)
      await flush()
    }
    expect(cloud.starts.map((s) => s.taskId ?? s.routineId)).toEqual([task.id, 'r'])
    expect(cloud.starts.every((s) => s.jobId !== 'j-pc' && s.origin === 'phone')).toBe(true)
    expect(store.get().tasks[done.id].status).toBe('done')
    expect(store.get().messages[cloudBubbleId('j-chat')].pending).toBe(false)
    expect(Object.values(store.get().messages).filter((m) => m.kind === 'error').map((m) => m.text)).toEqual(['cloudLostChat https://claude.ai/code/s9'])
  })

  it('lets go of its cloud job quietly when another device took it over', async () => {
    const { runner, cloud } = phone()
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    await flush()
    const jobId = cloud.starts[0].jobId
    cloud.emit({ type: 'session', sessionId: 'r1' })
    runner.cloudGone(jobId, 'r2')
    expect(store.get().jobs[jobId].state).toBe('running')
    runner.cloudGone(jobId, 'r1')
    await flush()
    expect(store.get().jobs[jobId].state).toBe('done')
    expect(store.get().tasks[task.id].status).toBe('running')
    runner.cloudLost(jobId, 'r1')
    await flush()
    expect(cloud.starts).toHaveLength(1)
    expect(cloud.stopped).toBe(0)
  })

  it('a running cloud job whose run vanished counts as lost, unless its answer already arrived', async () => {
    const view: CloudView = { warm: () => false, known: () => false, collected: false }
    const { runner, cloud } = phone({ cloud: view })
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    runner.send('main', 'Hallo')
    await flush()
    const [work, chat] = cloud.starts
    cloud.emit({ type: 'session', sessionId: 'r1' }, 0)
    cloud.emit({ type: 'session', sessionId: 'r2' }, 1)
    patchMessage(cloudBubbleId(chat.jobId), { text: 'Hallo zurück', pending: false })
    runner.tick()
    await flush()
    expect(cloud.starts).toHaveLength(2)
    ;(view as { collected: boolean }).collected = true
    runner.tick()
    await flush()
    expect(cloud.starts).toHaveLength(3)
    expect(cloud.starts[2].jobId).toBe(work.jobId)
    expect(store.get().jobs[chat.jobId].state).toBe('done')
  })

  it('thinks as hard as set for tasks, and on medium for chats and routines', async () => {
    const { runner, cloud } = phone()
    patchSettings({ taskEffort: 'max' })
    runner.startTask(createTask({ title: 'Bericht', goal: 'Schreiben' }).id)
    runner.send('main', 'Hallo')
    await flush()
    expect(cloud.starts.map((s) => [s.kind, s.effort])).toEqual([['task', 'max'], ['chat', 'medium']])
  })

  describe('takes along what it needs', () => {
    const says = (key: string, vars?: Record<string, string>) => [key, ...Object.values(vars ?? {})].join(' ')
    const begin = async (runner: Runner, title: string, goal: string) => {
      const task = createTask({ title, goal })
      runner.startTask(task.id)
      await flush()
      return task.id
    }

    it('connections only for work that sounds like them, everything when saving is off', async () => {
      const { runner, cloud } = phone()
      await begin(runner, 'Chemie', 'Erklär mir Ionenbindungen')
      await begin(runner, 'Post', 'Fass meine neuen Mails zusammen')
      patchSettings({ thrifty: false })
      await begin(runner, 'Physik', 'Erklär mir Kräfte')
      expect(cloud.starts.map((s) => s.gear)).toEqual(['lean', 'links', 'all'])
    })

    it('the plan only when the words ask for it, and the time in no instruction', async () => {
      const { runner, cloud } = phone()
      addPlan({ title: 'Zahnarzt', day: '2026-12-11', time: '15:00' })
      await begin(runner, 'Chemie', 'Erklär mir Ionenbindungen')
      await begin(runner, 'Überblick', 'Was steht heute an?')
      expect(cloud.starts[0].state).toBeUndefined()
      expect(cloud.starts[1].state).toContain('15:00: Zahnarzt')
      expect(cloud.starts[1].state).not.toContain('10:00')
      at(clock + 5 * 60_000)
      await begin(runner, 'Morgen', 'Was steht morgen an?')
      expect(cloud.starts[2].state).toContain('Zahnarzt')
      expect(cloud.starts[2].system).toBe(cloud.starts[0].system)
      expect(cloud.starts[0].system).not.toMatch(/Jetzt ist|10:00|`date`/)
    })

    it('work that turns out to lack connections starts again with them, remembers it and does not count as lost', async () => {
      const { runner, cloud } = phone()
      const id = await begin(runner, 'Rechnung', 'Such die Rechnung vom Mai')
      const { jobId } = cloud.starts[0]
      cloud.emit({ type: 'session', sessionId: 'r1' })
      expect(runner.cloudLost(jobId, 'r1', 'links')).toBe(true)
      await flush()
      expect(cloud.starts[1]).toMatchObject({ jobId, gear: 'links' })
      expect(cloud.starts[1].resume).toBeUndefined()
      expect(store.get().tasks[id]).toMatchObject({ links: true, status: 'running' })
      cloud.emit({ type: 'session', sessionId: 'r2' })
      runner.cloudLost(jobId, 'r2')
      await flush()
      expect(cloud.starts[2]).toMatchObject({ jobId, gear: 'links' })
      expect(store.get().tasks[id].status).toBe('running')
    })

    it('a built-in routine the plan, and the weekly one both weeks of it', async () => {
      const { runner, cloud } = phone()
      addPlan({ title: 'Zahnarzt', day: '2026-12-11', time: '11:00', fixed: true })
      addPlan({ title: 'Ausflug', day: '2026-12-22' })
      const days = [0, 1, 2, 3, 4, 5, 6]
      for (const [id, schedule] of [['checkin', { type: 'interval', everyHours: 3, from: '10:00', to: '19:00', days }], ['week', { type: 'daily', time: '18:00', days }]] as const)
        upsertRoutine({ id, builtin: id, title: id, prompt: '', runOn: 'auto', enabled: true, threadId: 'main', lastRunAt: null, createdAt: clock, updatedAt: clock, schedule: schedule as Routine['schedule'] })
      runner.runRoutine('checkin')
      await flush()
      runner.runRoutine('week')
      await flush()
      const [checkin, week] = cloud.starts
      expect(checkin.prompt).toContain('- 11:00: Zahnarzt')
      expect(checkin.state).toContain('Zahnarzt')
      expect(checkin.state).not.toContain('Ausflug')
      expect(week.state).toContain('Ausflug')
    })

    it('a routine keeps the connections it needed once', async () => {
      const { runner, cloud } = phone()
      upsertRoutine({ id: 'r', title: 'Rechnungen', prompt: 'Such offene Rechnungen', runOn: 'auto', enabled: true, threadId: 'main', lastRunAt: null, createdAt: clock, updatedAt: clock, schedule: { type: 'daily', time: '22:00', days: [1] } })
      runner.runRoutine('r')
      await flush()
      cloud.emit({ type: 'session', sessionId: 'r1' })
      runner.cloudLost(cloud.starts[0].jobId, 'r1', 'links')
      await flush()
      runner.runRoutine('r')
      await flush()
      expect(cloud.starts.map((s) => s.gear)).toEqual(['lean', 'links', 'links'])
    })

    it('a connection that is missing at claude.ai is named in plain words', async () => {
      const { runner, cloud } = phone({ text: says })
      const id = await begin(runner, 'Rechnung', 'Such die Rechnung in Notion')
      runner.cloudResult(cloudJob(cloud.starts[0], 'r1'), { status: 'ask', needs: 'Notion', text: 'Dafür brauche ich …', at: clock }, null)
      expect(store.get().tasks[id].status).toBe('needs-you')
      expect(Object.values(store.get().messages).find((m) => m.kind === 'question')?.text).toBe('cloudNeeds Notion')
      runner.send('main', 'Was steht in meinem Postfach?')
      await flush()
      const chat = cloud.starts.at(-1)!
      runner.cloudResult(cloudJob(chat, 'r2'), { status: 'ask', needs: 'Gmail', text: 'Dafür brauche ich …', at: clock }, null)
      expect(store.get().messages[cloudBubbleId(chat.jobId)]).toMatchObject({ text: 'cloudNeeds Gmail', pending: false })
    })

    it('a limit in the cloud pauses the work until it resets', async () => {
      const { runner, cloud } = phone()
      const id = await begin(runner, 'Recherche', 'Flüge')
      const { jobId } = cloud.starts[0]
      for (const run of ['r1', 'r2']) {
        cloud.emit({ type: 'session', sessionId: run })
        store.set({ usage: { pro: usage({ blockedUntil: clock + HOUR }) } })
        runner.cloudLost(jobId, run, 'limit')
        await flush()
        expect(store.get().tasks[id]).toMatchObject({ status: 'waiting', waitUntil: clock + HOUR })
        at(clock + HOUR)
        runner.tick()
        await flush()
      }
      expect(cloud.starts).toHaveLength(3)
      expect(store.get().tasks[id].status).toBe('running')
    })

    it('another device goes on with what a run handed back, chats too', async () => {
      const { runner, cloud } = phone()
      const task = createTask({ title: 'Rechnung', goal: 'Such die Rechnung vom Mai', status: 'running' })
      const from = { run: 'r9', title: '', system: '', threadId: 'main', origin: 'pc', createdAt: clock - HOUR }
      appendMessage({ id: cloudBubbleId('j-chat'), threadId: 'main', role: 'assistant', text: '', pending: true, jobId: 'j-chat' })
      runner.cloudTakeOver({ ...from, id: 'j-pc', kind: 'task', prompt: 'x', taskId: task.id }, null, 'links')
      runner.cloudTakeOver({ ...from, id: 'j-chat', kind: 'chat', prompt: 'Und im April?' }, null, 'links')
      await flush()
      expect(cloud.starts.map((s) => [s.taskId, s.gear])).toEqual([[task.id, 'links'], [undefined, 'links']])
      expect(cloud.starts[1].prompt).toContain('Und im April?')
      expect(store.get().messages[cloudBubbleId('j-chat')].deletedAt).toBe(clock)
      expect(Object.values(store.get().messages).filter((m) => m.kind === 'error')).toEqual([])
    })

    it('a waiting run helps only work that it can do', async () => {
      const view: CloudView = { warm: (_, need) => need === 'lean', known: () => true, collected: true }
      const { runner, cloud } = phone({ cloud: view })
      store.set({ usage: { pro: usage({ cloudStarts: { phone: { day: '2026-12-11', count: 5 } } }) } })
      const post = await begin(runner, 'Post', 'Fass meine neuen Mails zusammen')
      await begin(runner, 'Chemie', 'Erklär mir Ionenbindungen')
      expect(cloud.starts.map((s) => s.title)).toEqual(['Chemie'])
      expect(store.get().tasks[post].status).toBe('waiting')
    })
  })

  it('quitting the PC hands its open work to the cloud with what is done so far', async () => {
    const { runner, local, cloud } = pc()
    const task = createTask({ title: 'Recherche', goal: 'Flüge vergleichen' })
    runner.startTask(task.id)
    await flush()
    local.emit({ type: 'session', sessionId: 's1' }, 0)
    local.emit({ type: 'activity', activity: { id: 'a1', label: 'Preise gesammelt', status: 'done', at: clock } }, 0)
    at(clock + 1000)
    runner.send('main', 'Und das Wetter?')
    await flush()
    local.emit({ type: 'session', sessionId: 's2' }, 1)
    local.emit({ type: 'text', text: 'Ich schaue nach' }, 1)
    expect(await runner.handOver()).toBe(2)
    expect(local.stopped).toBe(2)
    const [work, chat] = cloud.starts
    expect(work.prompt).toContain(handOverPrompt(['Preise gesammelt'], ''))
    expect(work.prompt).toContain('Flüge vergleichen')
    expect(chat.prompt).toContain('Und das Wetter?')
    expect(chat.prompt).toContain(handOverPrompt([], 'Ich schaue nach'))
    expect(store.get().jobs[work.jobId]).toMatchObject({ pin: 'cloud', handedOver: true, state: 'running', engine: 'cloud' })
  })

  it('work meant for the PC stays there when it quits, and handed-over jobs come home on restart', async () => {
    const { runner, local, cloud } = pc()
    upsertRoutine({ id: 'r', title: 'Backup', prompt: 'Sichern', runOn: 'pc', enabled: true, threadId: 'main', lastRunAt: null, createdAt: clock, updatedAt: clock, schedule: { type: 'daily', time: '22:00', days: [1, 2, 3, 4, 5] } })
    runner.runRoutine('r')
    await flush()
    expect(await runner.handOver()).toBe(0)
    expect(local.stopped).toBe(0)
    upsertJob({ id: 'jh', kind: 'task', threadId: 'main', taskId: createTask({ title: 'A', goal: 'B' }).id, prompt: '', state: 'waiting', waitUntil: clock + HOUR, attempts: 1, origin: 'pc', pin: 'cloud', handedOver: true, createdAt: clock, updatedAt: clock })
    runner.recover()
    expect(store.get().jobs.jh.pin).toBeUndefined()
    expect(cloud.starts).toHaveLength(0)
  })

  describe('by ChatGPT', () => {
    const gpt = () => account({ id: 'gpt', name: 'ChatGPT', kind: 'chatgpt', order: 1, cloud: { testedAt: 1 } })

    function limited(over: Partial<RunnerDeps> = {}) {
      const world = phone({ text: (key, vars) => (vars?.url ? `${key} ${vars.url}` : key), ...over })
      store.set({ accounts: [cloudPro(), gpt()], usage: { pro: usage({ blockedUntil: clock + HOUR }) } })
      return world
    }

    it('gets its own instructions and the whole conversation each time', async () => {
      const { runner, cloud } = limited()
      runner.send('main', 'Wie hoch ist der Großglockner?')
      await flush()
      expect(cloud.starts[0].account.id).toBe('gpt')
      expect(cloud.starts[0].system).toContain('Du bist ChatGPT')
      at(clock + 1000)
      cloudAnswer(runner, cloud, 'gpt-1', '3798 Meter.')
      expect(store.get().messages[cloudBubbleId(cloud.starts[0].jobId)]).toMatchObject({ text: '3798 Meter.', pending: false, accountId: 'gpt' })
      at(clock + 1000)
      runner.send('main', 'Und der Ortler?')
      await flush()
      expect(cloud.starts[1].resume).toBeUndefined()
      expect(cloud.starts[1].prompt).toContain('Mensch: Wie hoch ist der Großglockner?\nChatGPT: 3798 Meter.')
      at(clock + 1000)
      cloudAnswer(runner, cloud, 'gpt-2', '3905 Meter.')
      store.set({ usage: {} })
      at(clock + 1000)
      runner.send('main', 'Danke')
      await flush()
      expect(cloud.starts[2]).toMatchObject({ account: { id: 'pro' }, resume: undefined })
      expect(cloud.starts[2].system).toContain('Du bist Claude')
      expect(cloud.starts[2].prompt).toContain('ChatGPT: 3905 Meter.')
    })

    it('says who answered on a device that only collects the answer', () => {
      const { runner } = limited()
      const job = { id: 'j-pc', run: 'gpt-9', kind: 'chat' as const, title: '', prompt: 'x', system: '', threadId: 'main', origin: 'pc', createdAt: clock }
      runner.cloudResult(job, { status: 'done', text: 'Hallo', at: clock }, { run: 'gpt-9', account: 'gpt', device: 'pc', firedAt: clock, keepAliveMin: 0, pr: 1 })
      expect(store.get().messages[cloudBubbleId('j-pc')]).toMatchObject({ text: 'Hallo', accountId: 'gpt' })
      runner.cloudResult({ ...job, id: 'j-r', kind: 'routine' }, { status: 'done', text: 'Guten Morgen', at: clock }, { run: 'gpt-9', account: 'gpt', device: 'pc', firedAt: clock, keepAliveMin: 0, pr: 1 })
      expect(store.get().messages['msg-cloud-j-r']).toMatchObject({ text: 'Guten Morgen', accountId: 'gpt' })
    })

    it('shows that it has begun', async () => {
      const { runner, cloud } = limited()
      const task = createTask({ title: 'Recherche', goal: 'Flüge' })
      runner.startTask(task.id)
      await flush()
      cloud.emit({ type: 'session', sessionId: 'gpt-1', url: 'https://github.com/alex/ensemble-daten/pull/1' })
      runner.cloudStarted(cloudJob(cloud.starts[0], 'gpt-1'), clock)
      expect(store.get().tasks[task.id].steps.at(-1)).toMatchObject({ label: 'gptWorking', status: 'running' })
      expect(store.get().tasks[task.id].session?.url).toBe('https://github.com/alex/ensemble-daten/pull/1')
    })

    it('hands a question back and gives the answer along with it', async () => {
      const { runner, cloud } = limited()
      const task = createTask({ title: 'Referat', goal: 'Vulkane' })
      runner.startTask(task.id)
      await flush()
      at(clock + 1000)
      cloudAnswer(runner, cloud, 'gpt-1', 'Für welche Klasse?', 0, 'ask')
      expect(store.get().tasks[task.id].status).toBe('needs-you')
      at(clock + 1000)
      runner.startTask(task.id, 'Für die vierte')
      await flush()
      expect(cloud.starts[1].resume).toBeUndefined()
      expect(cloud.starts[1].prompt).toMatch(/Vulkane[^]*Für welche Klasse\?[^]*Für die vierte/)
    })

    it('a silent ChatGPT is named as the reason, not a cloud session', async () => {
      const { runner, cloud } = limited()
      const task = createTask({ title: 'Recherche', goal: 'Flüge' })
      runner.startTask(task.id)
      await flush()
      const jobId = cloud.starts[0].jobId
      for (const run of ['gpt-1', 'gpt-2']) {
        cloud.emit({ type: 'session', sessionId: run, url: `https://github.com/${run}` })
        runner.cloudLost(jobId, run)
        await flush()
      }
      expect(store.get().tasks[task.id]).toMatchObject({ status: 'failed', summary: 'gptLost https://github.com/gpt-2' })
      expect(Object.values(store.get().messages).filter((m) => m.kind === 'error').map((m) => [m.text, m.taskRefs])).toEqual([
        ['gptSilent https://github.com/gpt-1', undefined],
        ['gptLost https://github.com/gpt-2', [task.id]],
      ])
      appendMessage({ id: cloudBubbleId('j-chat'), threadId: 'main', role: 'assistant', text: '', pending: true, jobId: 'j-chat' })
      runner.cloudTakeOver({ id: 'j-chat', run: 'gpt-3', kind: 'chat', title: '', prompt: '', system: '', threadId: 'main', origin: 'pc', createdAt: clock }, 'https://github.com/gpt-3')
      expect(Object.values(store.get().messages).filter((m) => m.kind === 'error').map((m) => m.text)).toContain('gptLostChat https://github.com/gpt-3')
    })

    it('says so when it did not answer Claude', () => {
      const { runner } = limited()
      const task = createTask({ title: 'Recherche', goal: 'Flüge' })
      const job = { id: 'j1', run: 'r1', kind: 'task' as const, title: '', prompt: 'x', system: '', threadId: 'main', taskId: task.id, origin: 'phone', createdAt: clock }
      runner.cloudResult(job, { status: 'done', text: 'Selbst gemacht', at: clock, silent: { account: 'gpt', url: 'https://github.com/4' } }, null)
      expect(store.get().tasks[task.id]).toMatchObject({ status: 'done', summary: 'Selbst gemacht' })
      expect(Object.values(store.get().messages).filter((m) => m.kind === 'error').map((m) => [m.text, m.taskRefs])).toEqual([['gptHelper https://github.com/4', undefined]])
    })

    it('says so when a change it asked for could not be made', async () => {
      const { runner } = limited({ text: (key, vars) => [key, vars?.what].filter(Boolean).join(': ') })
      const job = { id: 'j1', run: 'gpt-1', kind: 'chat' as const, title: '', prompt: 'x', system: '', threadId: 'main', origin: 'pc', createdAt: clock }
      const tool = (n: number, name: string, input: Record<string, unknown>) => runner.cloudTool(job, { n, at: clock, name, input })
      await tool(1, 'remember', { fact: 'Trinkt gern Tee', topic: 'vorlieben' })
      await tool(2, 'unreadable', {})
      await tool(3, 'create_routine', { title: 'Lernen', prompt: 'x', schedule: 'daily' })
      await tool(4, 'change_plan', { changes: '[{"do":"add","title":"Gym","day":"2026-12-12"},{"do":"done","id":"weg"}]' })
      await tool(5, 'fly_away', {})
      const errors = Object.values(store.get().messages).filter((m) => m.kind === 'error')
      expect(errors.map((m) => m.text)).toEqual(['gptUnread', 'gptRefused: Zeitplan unvollständig', 'gptRefused: [weg] gibt es nicht (mehr)', 'gptRefused: Unbekanntes Werkzeug fly_away'])
      expect(errors.every((m) => m.threadId === 'main' && !m.taskRefs)).toBe(true)
      expect(Object.values(store.get().plan).map((i) => i.title)).toEqual(['Gym'])
      await runner.cloudTool({ ...job, run: 'r1' }, { n: 6, at: clock, name: 'fly_away', input: {} })
      expect(Object.values(store.get().messages).filter((m) => m.kind === 'error')).toHaveLength(4)
    })

    it('a passed test makes the account ready, a failed one does not', () => {
      const { runner } = limited()
      store.set({ accounts: [{ ...gpt(), cloud: undefined }] })
      const probe = { id: 'probe', run: 'gpt-1', kind: 'probe' as const, title: 'Test', prompt: '', system: '', threadId: 'main', origin: 'phone', createdAt: clock }
      const info = { run: 'gpt-1', account: 'gpt', device: 'phone', firedAt: clock, keepAliveMin: 0, pr: 1 }
      runner.cloudResult(probe, { status: 'failed', text: 'kaputt', at: clock }, info)
      expect(store.get().accounts[0].cloud).toBeUndefined()
      runner.cloudResult(probe, { status: 'done', text: 'Bereit', at: clock + 5 }, info)
      expect(store.get().accounts[0].cloud).toEqual({ testedAt: clock + 5 })
    })

    it('quitting the PC hands work to ChatGPT only if it may stand in', async () => {
      for (const standIn of [false, true]) {
        const { runner, local, cloud } = pc()
        store.set({ accounts: [account({ id: 'pro' }), gpt()], secrets: { pro: true }, jobs: {} })
        patchSettings({ standIn })
        runner.startTask(createTask({ title: 'Recherche', goal: 'Flüge' }).id)
        await flush()
        expect(local.starts).toHaveLength(1)
        expect(await runner.handOver()).toBe(standIn ? 1 : 0)
        expect(cloud.starts.map((s) => s.account.id)).toEqual(standIn ? ['gpt'] : [])
      }
    })
  })
})

describe('writing down what work costs', () => {
  const use = { input: 10, cacheRead: 200, cacheWrite: 30, output: 4, calls: 1 }

  beforeEach(() => upsertThread(mainThread(clock, 'Ensemble')))

  it('adds up the work and the final check of a task', async () => {
    const { runner, local } = setup()
    const task = createTask({ title: 'Recherche', goal: 'Flüge' })
    runner.startTask(task.id)
    await flush()
    for (const text of ['Gefunden.', 'PASST']) {
      local.emit({ type: 'session', sessionId: 's1' })
      local.emit({ type: 'tokens', use, size: 1000 })
      local.emit({ type: 'done', text })
      await flush()
    }
    expect(store.get().tasks[task.id].status).toBe('done')
    expect(Object.values(store.get().spent)).toEqual([expect.objectContaining({ kind: 'task', of: task.id, at: clock, input: 20, cacheRead: 400, cacheWrite: 60, output: 8, calls: 2 })])
  })

  it('takes the numbers a cloud answer brings along, also when it failed', async () => {
    const { runner } = setup()
    const job = { id: 'j1', run: 'r1', kind: 'chat', threadId: 'main', title: '', model: '', effort: null, prompt: '', createdAt: clock } as unknown as CloudJob
    runner.cloudResult(job, { status: 'done', text: 'Hallo', at: clock + 5, usage: use }, null)
    runner.cloudResult({ ...job, id: 'j2' }, { status: 'failed', text: 'Ging nicht', at: clock + 6, usage: use }, null)
    runner.cloudResult({ ...job, id: 'j3' }, { status: 'done', text: 'Ohne Zahlen', at: clock + 7 }, null)
    expect(Object.values(store.get().spent).map((s) => [s.id, s.kind, s.of, s.at, s.cacheRead])).toEqual([['cloud-j1', 'chat', 'main', clock + 5, 200], ['cloud-j2', 'chat', 'main', clock + 6, 200]])
  })
})

describe('keeping talks small on the PC', () => {
  const MIN = 60_000
  const use = { input: 1, cacheRead: 2, cacheWrite: 3, output: 4, calls: 1 }
  const words = ['Erzähl mir was über Säuren', 'Und Basen?', 'Danke, und jetzt Salze']
  const wait = (ms: number) => vi.setSystemTime((clock += ms))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    wait(0)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function answer(all: ReturnType<typeof setup>, session: string, text: string, size: number, gear: 'lean' | 'links' = 'lean') {
    all.local.emit({ type: 'session', sessionId: session })
    wait(1000)
    all.local.emit({ type: 'text', text })
    all.local.emit({ type: 'tokens', use, size, gear })
    all.local.emit({ type: 'done', text })
    await flush()
  }

  async function chat(over: Partial<RunnerDeps> = {}, size = 40_000, gear: 'lean' | 'links' = 'lean') {
    upsertThread(mainThread(clock, 'Ensemble'))
    const all = setup(over)
    all.runner.send('main', words[0])
    await flush()
    await answer(all, 's1', 'Säuren geben Protonen ab.', size, gear)
    const say = async (text: string) => {
      all.runner.send('main', text)
      await flush()
      return all.local.starts.at(-1)!
    }
    return { ...all, say }
  }

  it('goes on in the same session while the last answer is fresh', async () => {
    const { say } = await chat()
    wait(2 * MIN)
    expect(await say(words[1])).toMatchObject({ resume: 's1', prompt: words[1], gear: 'lean' })
  })

  it('starts fresh with a recap when a long talk went cold', async () => {
    const all = await chat()
    wait(10 * MIN)
    const start = await all.say(words[1])
    expect(start.resume).toBeUndefined()
    expect(start.prompt).toBe(`Bisheriger Verlauf in diesem Kanal (zum Kontext):\nMensch: ${words[0]}\nClaude: Säuren geben Protonen ab.\n\n${words[1]}`)
    await answer(all, 's2', 'Basen nehmen sie auf.', 9000)
    wait(MIN)
    expect((await all.say(words[2])).resume).toBe('s2')
  })

  it('goes on with a short talk even after a long break', async () => {
    const { say } = await chat({}, 10_000)
    wait(3 * HOUR)
    expect(await say(words[1])).toMatchObject({ resume: 's1', prompt: words[1] })
  })

  it('starts fresh when a rule or the memory changed somewhere else, not when Claude changed it itself', async () => {
    let memory = ''
    const all = await chat({ memory: () => memory }, 9000)
    memory = '- Mag Tee.'
    expect((await all.say(words[1])).resume).toBeUndefined()
    all.local.emit({ type: 'session', sessionId: 's2' })
    memory = '- Mag Kaffee.'
    await answer(all, 's2', 'Gemerkt.', 9000)
    expect((await all.say(words[2])).resume).toBe('s2')
  })

  it('keeps what was loaded while the talk is warm, and travels light again afterwards', async () => {
    const all = await chat({}, 30_000, 'links')
    wait(MIN)
    expect(await all.say(words[1])).toMatchObject({ resume: 's1', gear: 'links' })
    await answer(all, 's1', 'Basen nehmen sie auf.', 31_000, 'links')
    wait(30 * MIN)
    expect(await all.say(words[2])).toMatchObject({ resume: undefined, gear: 'lean' })
  })

  it('goes on after an answer that broke off, as long as it is fresh', async () => {
    const all = await chat()
    await all.say(words[1])
    const breakOff = async () => {
      all.local.emit({ type: 'session', sessionId: 's1' })
      all.local.emit({ type: 'error', message: 'Netz weg' })
      wait(31_000)
      all.runner.tick()
      await flush()
    }
    await breakOff()
    await breakOff()
    expect(all.local.starts).toHaveLength(3)
    expect((await all.say(words[2])).resume).toBe('s1')
  })

  it('always goes on when saving is switched off', async () => {
    patchSettings({ thrifty: false })
    const { say } = await chat()
    wait(5 * HOUR)
    expect(await say(words[1])).toMatchObject({ resume: 's1', gear: 'all' })
  })

  async function task(size: number, text = 'Bericht steht.') {
    patchSettings({ verifyTasks: false })
    const all = setup()
    const made = createTask({ title: 'Bericht', goal: 'Schreib den Bericht.' })
    all.runner.startTask(made.id)
    await flush()
    await answer(all, 't1', text, size)
    const more = async (words: string) => {
      all.runner.startTask(made.id, words)
      await flush()
      return all.local.starts.at(-1)!
    }
    return { ...all, id: made.id, more }
  }

  it('a wish for a finished task starts from its summary once the work is long cold', async () => {
    const { more } = await task(50_000)
    wait(HOUR)
    const start = await more('Kürzer bitte')
    expect(start.resume).toBeUndefined()
    expect(start.prompt).toContain('Ziel: Schreib den Bericht.\n\nStand vom letzten Lauf: Bericht steht.')
    expect(start.prompt).toContain('Neue Nachricht dazu: Kürzer bitte')
  })

  it('a small or fresh task just goes on', async () => {
    const small = await task(25_000)
    wait(HOUR)
    expect(await small.more('Kürzer bitte')).toMatchObject({ resume: 't1', prompt: 'Kürzer bitte' })
    const fresh = await task(80_000)
    wait(MIN)
    expect((await fresh.more('Kürzer bitte')).resume).toBe('t1')
  })

  it('a task that waits for an answer never loses its work', async () => {
    const all = await task(80_000)
    patchTask(all.id, { status: 'needs-you' })
    wait(8 * HOUR)
    expect((await all.more('Nimm die zweite')).resume).toBe('t1')
  })
})
