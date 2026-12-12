import type { AccountUsage, LimitWindow } from '../types'

export interface Versioned {
  id: string
  updatedAt: number
}

function newer<T extends Versioned>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b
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

export function mergeById<T extends Versioned>(local: Record<string, T>, remote: T[]): Record<string, T> {
  const next = { ...local }
  for (const r of remote) {
    const l = next[r.id]
    next[r.id] = l ? newer(l, r) : r
  }
  return next
}

function laterWindow(a: LimitWindow | null, b: LimitWindow | null, aNewer: boolean): LimitWindow | null {
  if (!a || !b) return a ?? b
  return aNewer ? a : b
}

export function mergeUsage(local: AccountUsage | undefined, remote: AccountUsage): AccountUsage {
  if (!local) return remote
  const localNewer = (local.checkedAt ?? 0) >= (remote.checkedAt ?? 0)
  const pick = <K extends 'day' | 'month'>(key: K, amount: 'dayUsd' | 'monthUsd') => {
    if (local[key] === remote[key]) return { [key]: local[key], [amount]: Math.max(local[amount], remote[amount]) }
    return local[key] > remote[key] ? { [key]: local[key], [amount]: local[amount] } : { [key]: remote[key], [amount]: remote[amount] }
  }
  return {
    ...(localNewer ? local : remote),
    fiveHour: laterWindow(local.fiveHour, remote.fiveHour, localNewer),
    weekly: laterWindow(local.weekly, remote.weekly, localNewer),
    blockedUntil: Math.max(local.blockedUntil ?? 0, remote.blockedUntil ?? 0) || null,
    ...pick('day', 'dayUsd'),
    ...pick('month', 'monthUsd'),
  } as AccountUsage
}

export function mergeLines(local: string, remote: string): string {
  const remoteLines = remote.split('\n')
  const known = new Set(remoteLines.map((l) => l.trim()).filter(Boolean))
  const added = local.split('\n').filter((l) => l.trim() && !known.has(l.trim()))
  if (!added.length) return remote
  return [remote.replace(/\n+$/, ''), ...added].join('\n') + '\n'
}
