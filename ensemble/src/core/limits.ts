import type { AccountUsage, LimitWindow, RateLimitInfo, UsageSnapshot, UsageWindowSnapshot } from './types'
import { dayKey, monthKey } from './time'

export interface RawRateLimit {
  status: string
  rateLimitType?: string
  utilization?: number
  resetsAt?: number
}

export function emptyUsage(now: number): AccountUsage {
  return { fiveHour: null, weekly: null, blockedUntil: null, day: dayKey(now), dayUsd: 0, month: monthKey(now), monthUsd: 0, checkedAt: null, error: null }
}

export function normalizeRateLimit(raw: RawRateLimit): RateLimitInfo {
  const type = raw.rateLimitType ?? ''
  const window = type === 'five_hour' ? 'five_hour' : type.startsWith('seven_day') ? 'weekly' : 'other'
  const status = raw.status === 'rejected' || raw.status === 'allowed_warning' ? raw.status : 'allowed'
  return {
    status,
    window,
    utilization: typeof raw.utilization === 'number' ? raw.utilization * 100 : null,
    resetsAt: typeof raw.resetsAt === 'number' ? raw.resetsAt * 1000 : null,
  }
}

function mergeWindow(current: LimitWindow | null, utilization: number | null, resetsAt: number | null, now: number): LimitWindow | null {
  if (utilization === null && resetsAt === null) return current
  const stale = current?.resetsAt != null && current.resetsAt <= now
  const base = stale ? null : current
  return { utilization: utilization ?? base?.utilization ?? 0, resetsAt: resetsAt ?? base?.resetsAt ?? null }
}

export function applyRateLimit(u: AccountUsage, info: RateLimitInfo, now: number): AccountUsage {
  const next = { ...u, checkedAt: now, error: null }
  const rejected = info.status === 'rejected'
  if (info.window === 'weekly') {
    next.weekly = mergeWindow(u.weekly, rejected ? 100 : info.utilization, info.resetsAt, now)
  } else if (info.window === 'five_hour') {
    next.fiveHour = mergeWindow(u.fiveHour, rejected ? 100 : info.utilization, info.resetsAt, now)
  }
  if (rejected && info.window !== 'weekly') next.blockedUntil = Math.max(info.resetsAt ?? now + 15 * 60_000, now)
  return next
}

function windowFrom(s: UsageWindowSnapshot | null | undefined): LimitWindow | null {
  if (!s || s.utilization === null) return null
  return { utilization: s.utilization, resetsAt: s.resets_at ? Date.parse(s.resets_at) : null }
}

export function applyUsageSnapshot(u: AccountUsage, s: UsageSnapshot, now: number): AccountUsage {
  const weeklies = [s.seven_day, s.seven_day_opus, s.seven_day_sonnet].map(windowFrom).filter((w): w is LimitWindow => w !== null)
  const weekly = weeklies.reduce<LimitWindow | null>((max, w) => (max === null || w.utilization > max.utilization ? w : max), null)
  const fiveHour = windowFrom(s.five_hour)
  const blockedUntil = fiveHour && fiveHour.utilization < 100 && u.blockedUntil !== null && u.blockedUntil > now ? null : u.blockedUntil
  return { ...u, fiveHour: fiveHour ?? u.fiveHour, weekly: weekly ?? u.weekly, blockedUntil, checkedAt: now, error: null }
}

export function addSpend(u: AccountUsage, usd: number, now: number): AccountUsage {
  const day = dayKey(now)
  const month = monthKey(now)
  return {
    ...u,
    day,
    month,
    dayUsd: (u.day === day ? u.dayUsd : 0) + usd,
    monthUsd: (u.month === month ? u.monthUsd : 0) + usd,
  }
}
