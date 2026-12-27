import { store, type LiveRun, type State } from './store'
import type { Account, AccountUsage, Connector, Device, Engine, Job, Message, Output, Routine, Settings, Task, Thread, ThreadSession } from './types'
import { paths, sharedSetting } from './sync/docs'
import { uid } from './ids'
import { MAIN_THREAD } from './defaults'

export function commit(update: (s: State) => Partial<State>, dirty: string[] = []): void {
  store.set((s) => {
    const patch = update(s)
    if (!dirty.length) return patch
    return { ...patch, dirty: [...new Set([...s.dirty, ...dirty])] }
  })
}

const now = () => Date.now()

export const openJob = (j: Job) => j.state === 'pending' || j.state === 'running' || j.state === 'waiting'

export function patchSettings(patch: Partial<Settings>): void {
  const shared = Object.keys(patch).some(sharedSetting)
  commit((s) => ({ settings: { ...s.settings, ...patch, ...(shared ? { updatedAt: now() } : {}) } }), shared ? [paths.settings] : [])
}

export function upsertAccount(account: Account): void {
  const next = { ...account, updatedAt: now() }
  commit((s) => ({ accounts: [...s.accounts.filter((a) => a.id !== account.id), next].sort((a, b) => a.order - b.order) }), [paths.accounts])
}

// + 1: Automatisches Ergänzen verliert gegen alles, was ein Mensch inzwischen woanders geändert hat.
export function amendAccount(id: string, patch: Partial<Account>): void {
  commit((s) => ({ accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: a.updatedAt + 1 } : a)) }), [paths.accounts])
}

export function removeAccount(id: string): void {
  commit((s) => ({ accounts: s.accounts.map((a) => (a.id === id ? { ...a, enabled: false, deletedAt: now(), updatedAt: now() } : a)) }), [paths.accounts])
}

export function setUsage(id: string, update: (u: AccountUsage) => AccountUsage, empty: AccountUsage): void {
  commit((s) => ({ usage: { ...s.usage, [id]: update(s.usage[id] ?? empty) } }), [paths.accounts])
}

export function upsertThread(thread: Thread): void {
  commit((s) => ({ threads: { ...s.threads, [thread.id]: { ...thread, updatedAt: now() } } }), [paths.threads])
}

export function createChannel(title: string): Thread {
  const t = now()
  const thread: Thread = { id: uid('c'), kind: 'channel', title, createdAt: t, updatedAt: t, sessions: {} }
  upsertThread(thread)
  return thread
}

export function setThreadSession(threadId: string, engine: Engine, session: ThreadSession | null): void {
  const thread = store.get().threads[threadId]
  if (!thread) return
  const sessions = { ...thread.sessions }
  if (session) sessions[engine] = session
  else delete sessions[engine]
  upsertThread({ ...thread, sessions })
}

export function appendMessage(m: Omit<Message, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Message, 'id' | 'createdAt'>>): Message {
  const t = now()
  const thread = store.get().threads[m.threadId]
  const message: Message = { id: uid('m'), createdAt: t, updatedAt: t, ...m, threadId: thread && !thread.deletedAt ? m.threadId : MAIN_THREAD }
  commit((s) => ({ messages: { ...s.messages, [message.id]: message } }), [paths.messages(message.threadId, message.createdAt)])
  return message
}

export function patchMessage(id: string, patch: Partial<Message> | ((m: Message) => Partial<Message>)): void {
  const current = store.get().messages[id]
  if (!current) return
  const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch), updatedAt: now() }
  commit((s) => ({ messages: { ...s.messages, [id]: next } }), [paths.messages(next.threadId, next.createdAt)])
}

export function createTask(input: Pick<Task, 'title' | 'goal'> & Partial<Pick<Task, 'id' | 'status' | 'threadId' | 'routineId' | 'files' | 'learn'>>): Task {
  const t = now()
  const task: Task = {
    id: input.id ?? uid('t'),
    title: input.title,
    goal: input.goal,
    status: input.status ?? 'queued',
    threadId: input.threadId ?? MAIN_THREAD,
    routineId: input.routineId,
    files: input.files?.length ? input.files : undefined,
    ...(input.learn ? { learn: input.learn } : {}),
    createdAt: t,
    updatedAt: t,
    costUsd: 0,
    steps: [],
  }
  commit((s) => ({ tasks: { ...s.tasks, [task.id]: task } }), [paths.task(task.id)])
  return task
}

export function patchTask(id: string, patch: Partial<Task> | ((t: Task) => Partial<Task>)): void {
  const current = store.get().tasks[id]
  if (!current) return
  const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch), updatedAt: now() }
  commit((s) => ({ tasks: { ...s.tasks, [id]: next } }), [paths.task(id)])
}

export function upsertRoutine(routine: Routine): void {
  commit((s) => ({ routines: { ...s.routines, [routine.id]: { ...routine, updatedAt: now() } } }), [paths.routines])
}

export function patchRoutine(id: string, patch: Partial<Routine>): void {
  const current = store.get().routines[id]
  if (current) upsertRoutine({ ...current, ...patch })
}

export function removeRoutine(id: string): void {
  patchRoutine(id, { enabled: false, deletedAt: now() })
}

export function addOutput(output: Omit<Output, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Output {
  const existing = output.id ? store.get().outputs[output.id] : undefined
  if (existing) return existing
  const t = now()
  const full: Output = { createdAt: t, updatedAt: t, ...output, id: output.id ?? uid('o') }
  commit((s) => ({ outputs: { ...s.outputs, [full.id]: full } }), [paths.outputs])
  return full
}

export function setMemoryDoc(path: string, content: string): void {
  commit((s) => ({ memory: { ...s.memory, [path]: { path, content, updatedAt: now() } } }), [paths.memory(path)])
}

export function upsertConnector(connector: Connector): void {
  store.set((s) => ({ connectors: s.connectors.some((c) => c.id === connector.id) ? s.connectors.map((c) => (c.id === connector.id ? connector : c)) : [...s.connectors, connector] }))
}

export function removeConnector(id: string): void {
  store.set((s) => ({ connectors: s.connectors.filter((c) => c.id !== id) }))
}

export function upsertJob(job: Job): void {
  const next = { ...job, updatedAt: now() }
  const s = store.get()
  const relayed = (j: Job | undefined) => j?.target === 'pc' && j.origin === s.deviceId
  commit((st) => ({ jobs: { ...st.jobs, [job.id]: next } }), relayed(job) || relayed(s.jobs[job.id]) ? [paths.relay(job.id)] : [])
}

export function dropJob(id: string): void {
  store.set((s) => {
    const jobs = { ...s.jobs }
    delete jobs[id]
    return { jobs }
  })
}

export function patchJob(id: string, patch: Partial<Job>): Job | null {
  const current = store.get().jobs[id]
  if (!current) return null
  const next = { ...current, ...patch }
  upsertJob(next)
  return next
}

export function finishRelay(id: string): void {
  commit((s) => {
    const jobs = { ...s.jobs }
    delete jobs[id]
    return { jobs }
  }, [paths.relay(id)])
}

export function heartbeat(device: Device): void {
  commit((s) => ({ devices: { ...s.devices, [device.id]: device } }), [paths.device(device.id)])
}

export function setLive(jobId: string, patch: Partial<{ text: string; activity: string | null }> | null): void {
  store.set((s) => {
    const live = { ...s.live }
    if (patch === null) delete live[jobId]
    else {
      const prev = live[jobId] as LiveRun | undefined
      live[jobId] = { jobId, text: prev?.text ?? '', activity: prev?.activity ?? null, ...patch }
    }
    return { live }
  })
}
