import type { State } from '../store'
import type { Account, AccountUsage, DayResult, Device, Feed, Job, Message, Output, PlanItem, PlanSeries, Routine, Settings, Spent, Task, Thread } from '../types'
import type { Review } from '../learn/recall'
import type { StudySet, StudySubject } from '../learn/types'
import { shared } from '../limits'
import { dayKey, utcDay } from '../time'
import { mergeById, mergeLines, mergeMessage, mergePlan, mergeRecords, mergeReviews, mergeStreak, mergeTask, mergeUsage, newer, theirs } from './merge'

export const MEMORY_PREFIX = 'memory:'

export const paths = {
  threads: '/threads.json',
  routines: '/routines.json',
  outputs: '/outputs.json',
  accounts: '/accounts.json',
  settings: '/settings.json',
  series: '/series.json',
  streak: '/streak.json',
  subjects: '/learn/subjects.json',
  plan: (at: number) => `/plan/${utcDay(at).slice(0, 7)}.json`,
  spent: (at: number) => `/spent/${utcDay(at)}.json`,
  feed: (id: string) => `/feeds/${id}.json`,
  set: (id: string) => `/learn/sets/${id}.json`,
  progress: (id: string) => `/learn/progress/${id}.json`,
  messages: (threadId: string, at: number) => `/messages/${threadId}/${dayKey(at)}.json`,
  task: (id: string) => `/tasks/${id}.json`,
  device: (id: string) => `/devices/${id}.json`,
  relay: (id: string) => `/relay/${id}.json`,
  memory: (path: string) => `${MEMORY_PREFIX}${path}`,
}

const SHARED_SETTINGS = [
  'name',
  'address',
  'language',
  'model',
  'chatModel',
  'taskEffort',
  'instructions',
  'tone',
  'length',
  'proactivity',
  'quietFrom',
  'quietTo',
  'pauseAll',
  'rules',
  'webTools',
  'distribution',
  'workWhere',
  'verifyTasks',
  'cloudOpenMin',
  'thrifty',
  'executor',
  'executorFallback',
  'standIn',
  'taskBudgetUsd',
  'routineBudgetUsd',
  'notify',
  'planStudy',
  'planRemindAt',
  'dismissed',
  'outfit',
  'timezone',
  'onboarded',
  'updatedAt',
] as const satisfies readonly (keyof Settings)[]

type SharedSettings = Pick<Settings, (typeof SHARED_SETTINGS)[number]>

export const sharedSetting = (key: string) => (SHARED_SETTINGS as readonly string[]).includes(key)

interface AccountsDoc {
  accounts: Account[]
  usage: Record<string, AccountUsage>
}

const values = <T>(r: Record<string, T>) => Object.values(r)

export const isProgress = (path: string): boolean => path.startsWith(paths.progress('').slice(0, -5))

export function buildDoc(path: string, s: State): string | null {
  if (isMemoryPath(path)) return s.memory[path.slice(MEMORY_PREFIX.length)]?.content ?? null
  const json = (v: unknown) => JSON.stringify(v)
  if (path === paths.threads) return json(values(s.threads))
  if (path === paths.routines) return json(values(s.routines))
  if (path === paths.outputs) return json(values(s.outputs))
  if (path === paths.accounts) return json({ accounts: s.accounts, usage: Object.fromEntries(Object.entries(s.usage).map(([id, u]) => [id, shared(u)])) } satisfies AccountsDoc)
  if (path === paths.settings) return json(Object.fromEntries(SHARED_SETTINGS.map((k) => [k, s.settings[k]])))
  if (path === paths.series) return json(values(s.series))
  if (path === paths.streak) return json(s.streak)
  if (path === paths.subjects) return json(values(s.subjects))
  const parts = path.split('/')
  if (parts[1] === 'plan') return json(values(s.plan).filter((i) => paths.plan(i.createdAt) === path))
  if (parts[1] === 'spent') return json(values(s.spent).filter((i) => paths.spent(i.at) === path))
  if (parts[1] === 'feeds') {
    const feed = s.feeds[parts[2].replace('.json', '')]
    return feed ? json(feed) : null
  }
  if (parts[1] === 'learn') {
    const id = parts[3].replace('.json', '')
    const doc = parts[2] === 'sets' ? s.sets[id] : s.reviews[id]
    return doc ? json(doc) : null
  }
  if (parts[1] === 'messages') {
    const [threadId, day] = [parts[2], parts[3].replace('.json', '')]
    return json(values(s.messages).filter((m) => m.threadId === threadId && dayKey(m.createdAt) === day))
  }
  if (parts[1] === 'tasks') {
    const task = s.tasks[parts[2].replace('.json', '')]
    return task ? json(task) : null
  }
  if (parts[1] === 'devices') {
    const device = s.devices[parts[2].replace('.json', '')]
    return device ? json(device) : null
  }
  if (parts[1] === 'relay') {
    const job = s.jobs[parts[2].replace('.json', '')]
    return job?.target === 'pc' ? json(job) : null
  }
  return null
}

export function applyDoc(path: string, content: string, s: State): Partial<State> {
  if (isMemoryPath(path)) {
    const docPath = path.slice(MEMORY_PREFIX.length)
    const local = s.memory[docPath]
    const dirty = s.dirty.includes(path)
    const merged = local && dirty ? mergeLines(local.content, content, s.synced[path]?.base) : content
    return { memory: { ...s.memory, [docPath]: { path: docPath, content: merged, updatedAt: Date.now() } } }
  }
  const data = JSON.parse(content) as unknown
  const joining = !s.synced[path]
  if (path === paths.threads) return { threads: mergeById(s.threads, data as Thread[], joining ? theirs : newer) }
  if (path === paths.routines) return { routines: mergeById(s.routines, data as Routine[], joining ? theirs : newer) }
  if (path === paths.outputs) return { outputs: mergeById(s.outputs, data as Output[]) }
  if (path === paths.accounts) {
    const doc = data as AccountsDoc
    const usage = { ...s.usage }
    for (const [id, u] of Object.entries(doc.usage)) usage[id] = mergeUsage(usage[id], u)
    return { accounts: mergeRecords(s.accounts, doc.accounts), usage }
  }
  if (path === paths.settings) {
    const remote = data as SharedSettings
    const wins = (remote.onboarded && (joining || !s.settings.onboarded)) || remote.updatedAt > s.settings.updatedAt
    return wins ? { settings: { ...s.settings, ...remote, notify: { ...s.settings.notify, ...remote.notify } } } : {}
  }
  if (path === paths.series) return { series: mergeById(s.series, data as PlanSeries[]) }
  if (path === paths.streak) return { streak: mergeStreak(s.streak, data as Record<string, DayResult>) }
  if (path === paths.subjects) return { subjects: mergeById(s.subjects, data as StudySubject[]) }
  if (isProgress(path)) {
    const id = path.split('/')[3].replace('.json', '')
    return { reviews: { ...s.reviews, [id]: mergeReviews(s.reviews[id], data as Record<string, Review>) } }
  }
  const kind = path.split('/')[1]
  if (kind === 'learn') return { sets: mergeById(s.sets, [data as StudySet]) }
  if (kind === 'plan') return { plan: mergeById(s.plan, data as PlanItem[], mergePlan) }
  if (kind === 'spent') return { spent: mergeById(s.spent, data as Spent[]) }
  if (kind === 'feeds') {
    const feed = data as Feed
    return (s.feeds[feed.id]?.fetchedAt ?? 0) > feed.fetchedAt ? {} : { feeds: { ...s.feeds, [feed.id]: feed } }
  }
  if (kind === 'messages') return { messages: mergeById(s.messages, data as Message[], mergeMessage) }
  if (kind === 'tasks') return { tasks: mergeById(s.tasks, [data as Task], mergeTask) }
  if (kind === 'devices') {
    const device = data as Device
    return device.id === s.deviceId ? {} : { devices: { ...s.devices, [device.id]: device } }
  }
  if (kind === 'relay') {
    const job = data as Job
    return s.jobs[job.id] ? {} : { jobs: { ...s.jobs, [job.id]: job } }
  }
  return {}
}

export function allDocKeys(s: State): string[] {
  const keys = new Set<string>([paths.threads, paths.routines, paths.outputs, paths.accounts, paths.settings])
  for (const m of values(s.messages)) keys.add(paths.messages(m.threadId, m.createdAt))
  for (const id of Object.keys(s.tasks)) keys.add(paths.task(id))
  for (const i of values(s.plan)) keys.add(paths.plan(i.createdAt))
  for (const i of values(s.spent)) keys.add(paths.spent(i.at))
  for (const id of Object.keys(s.feeds)) keys.add(paths.feed(id))
  if (Object.keys(s.series).length) keys.add(paths.series)
  if (Object.keys(s.streak).length) keys.add(paths.streak)
  if (Object.keys(s.subjects).length) keys.add(paths.subjects)
  for (const id of Object.keys(s.sets)) keys.add(paths.set(id))
  for (const id of Object.keys(s.reviews)) keys.add(paths.progress(id))
  for (const j of values(s.jobs)) if (j.target === 'pc') keys.add(paths.relay(j.id))
  for (const path of Object.keys(s.memory)) keys.add(paths.memory(path))
  if (s.devices[s.deviceId]) keys.add(paths.device(s.deviceId))
  return [...keys]
}

export function isMemoryPath(path: string): boolean {
  return path.startsWith(MEMORY_PREFIX)
}
