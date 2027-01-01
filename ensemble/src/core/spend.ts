import { commit } from './actions'
import { store } from './store'
import { paths } from './sync/docs'
import type { Job, JobKind, Spent, TokenUse } from './types'

const KEEP_MS = 35 * 24 * 3_600_000

// Alles umgerechnet auf neu gelesene Token, im Verhältnis der Preise von Anthropic.
export const weight = (u: TokenUse) => Math.round(u.input + u.cacheRead / 10 + u.cacheWrite * 1.25 + u.output * 5)

const joined = (a: TokenUse | undefined, b: TokenUse): TokenUse => ({
  input: (a?.input ?? 0) + b.input,
  cacheRead: (a?.cacheRead ?? 0) + b.cacheRead,
  cacheWrite: (a?.cacheWrite ?? 0) + b.cacheWrite,
  output: (a?.output ?? 0) + b.output,
  calls: (a?.calls ?? 0) + b.calls,
})

type Source = Pick<Job, 'id' | 'kind' | 'threadId' | 'taskId' | 'routineId'>

function write(id: string, { kind, threadId, taskId, routineId }: Source, use: TokenUse, now: number): void {
  const at = store.get().spent[id]?.at ?? now
  const entry: Spent = { ...use, id, kind, of: taskId ?? routineId ?? threadId, at, updatedAt: now }
  commit((s) => ({ spent: { ...Object.fromEntries(Object.entries(s.spent).filter(([, old]) => old.at > now - KEEP_MS)), [id]: entry } }), [paths.spent(at)])
}

const inCloud = (job: string) => `cloud-${job}`

export const spentLocal = (job: Source, use: TokenUse, now: number) => write(job.id, job, joined(store.get().spent[job.id], use), now)

export const spentCloud = (job: Source, use: TokenUse, at: number) => write(inCloud(job.id), job, use, at)

export const total = (runs: Spent[]) => runs.reduce((n, one) => n + weight(one), 0)

export const onJob = (spent: Record<string, Spent>, job = '') => total([spent[job], spent[inCloud(job)]].filter((one) => one !== undefined))

export const onTask = (spent: Record<string, Spent>, task: string) => total(Object.values(spent).filter((one) => one.kind === 'task' && one.of === task))

export function cached(runs: Spent[]): number {
  const sum = (of: (u: TokenUse) => number) => runs.reduce((n, one) => n + of(one), 0)
  return sum((u) => u.cacheRead) / (sum((u) => u.input + u.cacheRead + u.cacheWrite) || 1)
}

export interface Share {
  kind: JobKind
  of: string
  weight: number
  runs: number
}

function shares(runs: Spent[], key: (one: Spent) => string): Share[] {
  const found = new Map<string, Share>()
  for (const one of runs) {
    const share = found.get(key(one)) ?? { kind: one.kind, of: one.of, weight: 0, runs: 0 }
    found.set(key(one), { ...share, weight: share.weight + weight(one), runs: share.runs + 1 })
  }
  return [...found.values()].sort((a, b) => b.weight - a.weight)
}

export const byKind = (runs: Spent[]) => shares(runs, (one) => one.kind)
export const byThing = (runs: Spent[]) => shares(runs, (one) => `${one.kind} ${one.of}`)

export function lastDays(runs: Spent[], now: number): { at: number; runs: Spent[] }[] {
  const today = new Date(now)
  const starts = Array.from({ length: 8 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i).getTime())
  return starts.slice(0, 7).map((at, i) => ({ at, runs: runs.filter((one) => one.at >= at && one.at < starts[i + 1]) }))
}
