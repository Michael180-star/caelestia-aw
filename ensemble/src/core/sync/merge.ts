import type { AccountUsage, DayResult, LimitWindow, Message, PlanItem, Spend, Task, TaskStatus } from '../types'
import type { Review } from '../learn/recall'
import { shared } from '../limits'

interface Versioned {
  id: string
  updatedAt: number
  deletedAt?: number
}

const later = <T extends Versioned>(a: T, b: T): T => (a.updatedAt !== b.updatedAt ? (a.updatedAt > b.updatedAt ? a : b) : JSON.stringify(a) >= JSON.stringify(b) ? a : b)

function keepDeleted<T extends Versioned>(win: T, a: T, b: T): T {
  const deletedAt = Math.max(a.deletedAt ?? 0, b.deletedAt ?? 0)
  return deletedAt && win.deletedAt !== deletedAt ? { ...win, deletedAt } : win
}

export function newer<T extends Versioned>(a: T, b: T): T {
  return keepDeleted(later(a, b), a, b)
}

const OPEN = new Set<TaskStatus>(['queued', 'running', 'waiting', 'needs-you'])

const undoes = (stale: Task, finished: Task) =>
  (finished.status === 'done' || finished.status === 'failed') && !!finished.finishedAt && OPEN.has(stale.status) && (stale.startedAt ?? 0) <= (finished.startedAt ?? 0)

export function mergeTask(a: Task, b: Task): Task {
  const first = later(a, b)
  const other = first === a ? b : a
  const win = keepDeleted(undoes(first, other) ? other : first, a, b)
  const startedAt = Math.max(a.startedAt ?? 0, b.startedAt ?? 0)
  const cancelledAt = Math.max(a.cancelledAt ?? 0, b.cancelledAt ?? 0)
  if (!cancelledAt || cancelledAt <= startedAt || win.status === 'cancelled') return win
  return { ...win, status: 'cancelled', cancelledAt, finishedAt: win.finishedAt ?? cancelledAt }
}

export function theirs<T extends Versioned>(local: T, remote: T): T {
  return keepDeleted(remote, local, remote)
}

export function mergeMessage(a: Message, b: Message): Message {
  return !a.pending === !b.pending ? newer(a, b) : keepDeleted(a.pending ? b : a, a, b)
}

export function mergePlan(a: PlanItem, b: PlanItem): PlanItem {
  const win = newer(a, b)
  const tick = (a.tickAt ?? 0) === (b.tickAt ?? 0) ? win : (a.tickAt ?? 0) > (b.tickAt ?? 0) ? a : b
  const slips = [...new Set([...(a.slips ?? []), ...(b.slips ?? [])])].sort()
  if (tick.doneAt === win.doneAt && tick.tickAt === win.tickAt && slips.length === (win.slips?.length ?? 0)) return win
  return { ...win, doneAt: tick.doneAt, tickAt: tick.tickAt, slips: slips.length ? slips : undefined }
}

export function mergeStreak(a: Record<string, DayResult>, b: Record<string, DayResult>): Record<string, DayResult> {
  const out = { ...a }
  for (const [day, result] of Object.entries(b)) if (out[day] !== 'kept') out[day] = result
  return out
}

export function mergeReviews(a: Record<string, Review> = {}, b: Record<string, Review>): Record<string, Review> {
  const out = { ...a }
  for (const [id, r] of Object.entries(b)) if (!out[id] || r.last > out[id].last || (r.last === out[id].last && r.reps > out[id].reps)) out[id] = r
  return out
}

export function mergeRecords<T extends Versioned>(local: T[], remote: T[]): T[] {
  const out = new Map<string, T>()
  for (const r of local) out.set(r.id, r)
  for (const r of remote) {
    const l = out.get(r.id)
    out.set(r.id, l ? newer(l, r) : r)
  }
  return [...out.values()]
}

export function mergeById<T extends Versioned>(local: Record<string, T>, remote: T[], pick: (a: T, b: T) => T = newer): Record<string, T> {
  const next = { ...local }
  for (const r of remote) {
    const l = next[r.id]
    next[r.id] = l ? pick(l, r) : r
  }
  return next
}

function laterWindow(a: LimitWindow | null, b: LimitWindow | null, aNewer: boolean): LimitWindow | null {
  if (!a || !b) return a ?? b
  return aNewer ? a : b
}

function latestPeriod(a: string, aUsd: number, b: string, bUsd: number): [string, number] {
  if (a === b) return [a, Math.max(aUsd, bUsd)]
  return a > b ? [a, aUsd] : [b, bUsd]
}

function mergeSpend(a: Spend, b: Spend): Spend {
  const [day, dayUsd] = latestPeriod(a.day, a.dayUsd, b.day, b.dayUsd)
  const [month, monthUsd] = latestPeriod(a.month, a.monthUsd, b.month, b.monthUsd)
  return { day, dayUsd, month, monthUsd }
}

type Starts = NonNullable<AccountUsage['cloudStarts']>

function mergeStarts(a: Starts = {}, b: Starts = {}): Starts {
  const out = { ...b }
  for (const [device, s] of Object.entries(a)) {
    const o = out[device]
    out[device] = !o ? s : s.day === o.day ? { day: s.day, count: Math.max(s.count, o.count) } : s.day > o.day ? s : o
  }
  return out
}

export function mergeUsage(local: AccountUsage | undefined, incoming: AccountUsage): AccountUsage {
  const remote = shared(incoming)
  if (!local) return remote
  const localNewer = (local.checkedAt ?? 0) >= (remote.checkedAt ?? 0)
  const cloudNewer = (local.cloudCheckedAt ?? 0) >= (remote.cloudCheckedAt ?? 0)
  const spend = { ...remote.spend }
  for (const [device, s] of Object.entries(local.spend)) spend[device] = spend[device] ? mergeSpend(s, spend[device]) : s
  const merged: AccountUsage = {
    ...(localNewer ? local : remote),
    fiveHour: laterWindow(local.fiveHour, remote.fiveHour, localNewer),
    weekly: laterWindow(local.weekly, remote.weekly, localNewer),
    blockedUntil: Math.max(local.blockedUntil ?? 0, remote.blockedUntil ?? 0) || null,
    spend,
    error: local.error,
    errorUntil: local.errorUntil,
    errors: local.errors,
  }
  if (!local.cloudCheckedAt && !remote.cloudCheckedAt && !local.cloudStarts && !remote.cloudStarts) return merged
  return {
    ...merged,
    cloudError: (cloudNewer || local.cloudError === 'token' ? local.cloudError : remote.cloudError) ?? null,
    cloudCheckedAt: Math.max(local.cloudCheckedAt ?? 0, remote.cloudCheckedAt ?? 0),
    cloudBlockedUntil: (cloudNewer ? local.cloudBlockedUntil : remote.cloudBlockedUntil) ?? null,
    cloudStarts: mergeStarts(local.cloudStarts, remote.cloudStarts),
  }
}

const lines = (text: string) => new Set(text.split('\n').map((l) => l.trim()).filter(Boolean))

export function mergeLines(local: string, remote: string, base?: string): string {
  const inRemote = lines(remote)
  const inBase = lines(base ?? '')
  const inLocal = lines(local)
  const kept = remote.split('\n').filter((l) => !inBase.has(l.trim()) || inLocal.has(l.trim()))
  const added = local.split('\n').filter((l) => l.trim() && !inRemote.has(l.trim()) && !inBase.has(l.trim()))
  if (!added.length && kept.length === remote.split('\n').length) return remote
  const out = [kept.join('\n').replace(/\n+$/, ''), ...added].filter(Boolean).join('\n')
  return out ? `${out}\n` : ''
}
