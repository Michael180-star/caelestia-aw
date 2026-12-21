import type { Account, AccountKind, AccountUsage, Availability, Device, Distribution, Engine, Settings } from './types'
import { nextMidnight, nextMonthStart, nextUtcMidnight } from './time'
import { cloudStartsToday, spentThisMonth, spentToday } from './limits'
import { uid } from './ids'

type Choice = { account: Account } | { waitUntil: number | null }

export const GITHUB_SECRET = 'github'
export const routineSecret = (accountId: string) => `routine:${accountId}`
export const DEFAULT_CLOUD_STARTS = 5
const PC_FRESH_MS = 5 * 60_000

const blocked = (reason: Availability['reason'], until: number | null = null): Availability => ({ ok: false, reason, until })
const OK: Availability = { ok: true, reason: null, until: null }

export function newAccount(kind: AccountKind, name: string, accounts: Account[]): Account {
  const order = Math.max(-1, ...accounts.map((a) => a.order)) + 1
  return { id: uid('acc'), name, kind, enabled: true, order, share: 50, weeklyReservePct: 10, dailyBudgetUsd: null, monthlyBudgetUsd: null, existingLogin: false, createdAt: Date.now(), updatedAt: 0 }
}

export function needsSecret(a: Account): boolean {
  return !(a.kind !== 'api' && a.existingLogin)
}

export function usableHere(a: Account, secrets: Record<string, boolean>, device: string): boolean {
  return needsSecret(a) ? secrets[a.id] === true : a.device === device
}

export function cloudReady(a: Account, secrets: Record<string, boolean>): boolean {
  return a.kind === 'subscription' && !a.deletedAt && !!a.cloud?.routineId && secrets[routineSecret(a.id)] === true
}

export const usableFor = (engine: Engine, a: Account, secrets: Record<string, boolean>, device: string) =>
  engine === 'cloud' ? cloudReady(a, secrets) : usableHere(a, secrets, device)

export function availability(a: Account, u: AccountUsage | undefined, engine: Engine, now: number, usable: boolean, warm = false): Availability {
  if (!a.enabled) return blocked('disabled')
  if (engine === 'cloud' && a.kind !== 'subscription') return blocked('engine')
  if (!usable) return blocked(engine === 'cloud' ? 'no-cloud' : needsSecret(a) ? 'no-secret' : 'elsewhere')
  if (!u) return OK
  if (engine === 'cloud') {
    if (u.cloudError) return blocked('no-cloud')
    if (!warm && u.cloudBlockedUntil && u.cloudBlockedUntil > now) return blocked('limit', u.cloudBlockedUntil)
    if (!warm && cloudStartsToday(u, now) >= (a.cloud?.startsPerDay ?? DEFAULT_CLOUD_STARTS)) return blocked('cloud-starts', nextUtcMidnight(now))
  } else if (u.error) return blocked('account')

  if (a.kind !== 'api') {
    const { weekly, fiveHour } = u
    if (weekly && (weekly.resetsAt === null || weekly.resetsAt > now) && weekly.utilization >= 100 - a.weeklyReservePct) return blocked('weekly-reserve', weekly.resetsAt)
    if (fiveHour && fiveHour.resetsAt !== null && fiveHour.resetsAt > now && fiveHour.utilization >= 100) return blocked('limit', fiveHour.resetsAt)
  } else {
    if (a.dailyBudgetUsd !== null && spentToday(u, now) >= a.dailyBudgetUsd) return blocked('daily-budget', nextMidnight(now))
    if (a.monthlyBudgetUsd !== null && spentThisMonth(u, now) >= a.monthlyBudgetUsd) return blocked('monthly-budget', nextMonthStart(now))
  }
  if (u.blockedUntil !== null && u.blockedUntil > now) return blocked('limit', u.blockedUntil)
  return OK
}

export interface PickOptions {
  engine: Engine
  now: number
  distribution: Distribution
  usable: (a: Account) => boolean
  recentRuns: Record<string, number>
  usage?: Record<string, AccountUsage>
  warm?: (a: Account) => boolean
}

export function headroom(a: Account, u: AccountUsage | undefined, now: number): number {
  const w = u?.weekly
  const used = w && (w.resetsAt === null || w.resetsAt > now) ? w.utilization : 0
  return 100 - a.weeklyReservePct - used
}

function rank(accounts: Account[], o: PickOptions): Account[] {
  const pool = accounts.filter((a) => a.kind !== 'chatgpt').sort((a, b) => a.order - b.order)
  if (o.distribution === 'ordered') return pool
  if (o.distribution === 'subscriptions-first') {
    const room = (a: Account) => Math.round(headroom(a, o.usage?.[a.id], o.now))
    const subs = pool.filter((a) => a.kind === 'subscription').sort((a, b) => Number(o.warm?.(b) ?? 0) - Number(o.warm?.(a) ?? 0) || room(b) - room(a))
    return [...subs, ...pool.filter((a) => a.kind === 'api')]
  }
  const totalShare = pool.reduce((s, a) => s + Math.max(a.share, 0), 0) || 1
  const totalRuns = pool.reduce((s, a) => s + (o.recentRuns[a.id] ?? 0), 0)
  const deficit = (a: Account) => (o.recentRuns[a.id] ?? 0) - (totalRuns + 1) * (Math.max(a.share, 0) / totalShare)
  return pool.filter((a) => a.share > 0).sort((a, b) => deficit(a) - deficit(b))
}

export function pickAccount(accounts: Account[], usage: Record<string, AccountUsage>, o: PickOptions): Choice {
  let waitUntil: number | null = null
  for (const account of rank(accounts, { ...o, usage })) {
    const av = availability(account, usage[account.id], o.engine, o.now, o.usable(account), o.warm?.(account) ?? false)
    if (av.ok) return { account }
    if (av.until !== null && (waitUntil === null || av.until < waitUntil)) waitUntil = av.until
  }
  return { waitUntil }
}

export interface ExecutorOptions {
  accounts: Account[]
  usage: Record<string, AccountUsage>
  settings: Pick<Settings, 'executor' | 'executorFallback' | 'permission' | 'terminal'>
  now: number
  usable: (a: Account) => boolean
}

export function executorFor(o: ExecutorOptions): { account: Account } | { waitUntil: number } | null {
  const { executor, executorFallback, permission, terminal } = o.settings
  if (!executor || !terminal || permission === 'ask-always') return null
  const pool = o.accounts.filter((a) => a.kind === 'chatgpt' && !a.deletedAt).sort((a, b) => a.order - b.order)
  let waitUntil: number | null = null
  for (const account of pool) {
    const av = availability(account, o.usage[account.id], 'local', o.now, o.usable(account))
    if (av.ok) return { account }
    if (av.until !== null && (waitUntil === null || av.until < waitUntil)) waitUntil = av.until
  }
  return executorFallback === 'wait' && waitUntil !== null ? { waitUntil } : null
}

export function pcOnline(devices: Record<string, Device>, now: number): boolean {
  return Object.values(devices).some((d) => d.kind === 'desktop' && d.freeSubscription && now - d.seenAt < PC_FRESH_MS)
}
