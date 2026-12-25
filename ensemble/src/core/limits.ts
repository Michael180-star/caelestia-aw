import type { AccountUsage, LimitWindow, RateLimitInfo, Spend, UsageSnapshot, UsageWindowSnapshot } from './types'
import { dayKey, monthKey, utcDay } from './time'

const RETRY_MIN = [1, 5, 15, 60]

export interface RawRateLimit {
  status: string
  rateLimitType?: string
  utilization?: number
  resetsAt?: number
}

export function emptyUsage(): AccountUsage {
  return { fiveHour: null, weekly: null, blockedUntil: null, spend: {}, checkedAt: null, error: null }
}

export function refused(u: AccountUsage, error: string, now: number): AccountUsage {
  const errors = (u.errors ?? 0) + 1
  return { ...u, error, errors, errorUntil: now + RETRY_MIN[Math.min(errors, RETRY_MIN.length) - 1] * 60_000 }
}

export function accepted(u: AccountUsage): AccountUsage {
  const { errorUntil: _, errors: __, ...rest } = u
  return { ...rest, error: null }
}

export function shared(u: AccountUsage): AccountUsage {
  return u.cloudError === 'token' ? { ...accepted(u), cloudError: null } : accepted(u)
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
  const next = { ...accepted(u), checkedAt: now }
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
  return { ...u, fiveHour: fiveHour ?? u.fiveHour, weekly: weekly ?? u.weekly, blockedUntil, checkedAt: now }
}

export function addSpend(u: AccountUsage, usd: number, now: number, device: string): AccountUsage {
  const day = dayKey(now)
  const month = monthKey(now)
  const mine: Spend | undefined = u.spend[device]
  const next: Spend = {
    day,
    month,
    dayUsd: (mine?.day === day ? mine.dayUsd : 0) + usd,
    monthUsd: (mine?.month === month ? mine.monthUsd : 0) + usd,
  }
  return { ...u, spend: { ...u.spend, [device]: next } }
}

export function addCloudStart(u: AccountUsage, now: number, device: string): AccountUsage {
  const day = utcDay(now)
  const mine = u.cloudStarts?.[device]
  const count = (mine?.day === day ? mine.count : 0) + 1
  return { ...u, cloudStarts: { ...u.cloudStarts, [device]: { day, count } }, cloudError: null, cloudCheckedAt: now }
}

export function cloudStartsToday(u: AccountUsage | undefined, now: number): number {
  const day = utcDay(now)
  return Object.values(u?.cloudStarts ?? {}).reduce((sum, s) => sum + (s.day === day ? s.count : 0), 0)
}

export function spentToday(u: AccountUsage | undefined, now: number): number {
  const day = dayKey(now)
  return Object.values(u?.spend ?? {}).reduce((sum, s) => sum + (s.day === day ? s.dayUsd : 0), 0)
}

export function spentThisMonth(u: AccountUsage | undefined, now: number): number {
  const month = monthKey(now)
  return Object.values(u?.spend ?? {}).reduce((sum, s) => sum + (s.month === month ? s.monthUsd : 0), 0)
}
