import type { Account, AccountUsage, Availability, Distribution, Engine } from './types'
import { nextMidnight, nextMonthStart } from './time'
import { spentThisMonth, spentToday } from './limits'

export type Pick = { account: Account } | { waitUntil: number | null }

const blocked = (reason: Availability['reason'], until: number | null = null): Availability => ({ ok: false, reason, until })
const OK: Availability = { ok: true, reason: null, until: null }

export function needsSecret(a: Account): boolean {
  return !(a.kind === 'subscription' && a.existingLogin)
}

export function usableHere(a: Account, secrets: Record<string, boolean>, device: string): boolean {
  return needsSecret(a) ? secrets[a.id] === true : a.device === device
}

export function availability(a: Account, u: AccountUsage | undefined, engine: Engine, now: number, usable: boolean): Availability {
  if (!a.enabled) return blocked('disabled')
  if (engine === 'cloud' && a.kind === 'subscription') return blocked('engine')
  if (!usable) return blocked(needsSecret(a) ? 'no-secret' : 'elsewhere')
  if (!u) return OK
  if (u.error) return blocked('account')

  if (a.kind === 'subscription') {
    const weekly = u.weekly
    if (weekly && (weekly.resetsAt === null || weekly.resetsAt > now) && weekly.utilization >= 100 - a.weeklyReservePct) {
      return blocked('weekly-reserve', weekly.resetsAt)
    }
    const five = u.fiveHour
    if (five && five.resetsAt !== null && five.resetsAt > now && five.utilization >= 100) return blocked('limit', five.resetsAt)
  } else {
    if (a.dailyBudgetUsd !== null && spentToday(u, now) >= a.dailyBudgetUsd) {
      return blocked('daily-budget', nextMidnight(now))
    }
    if (a.monthlyBudgetUsd !== null && spentThisMonth(u, now) >= a.monthlyBudgetUsd) {
      return blocked('monthly-budget', nextMonthStart(now))
    }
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
}

function rank(accounts: Account[], o: PickOptions): Account[] {
  const byOrder = [...accounts].sort((a, b) => a.order - b.order)
  if (o.distribution === 'ordered') return byOrder
  if (o.distribution === 'subscriptions-first') {
    return [...byOrder.filter((a) => a.kind === 'subscription'), ...byOrder.filter((a) => a.kind === 'api')]
  }
  const totalShare = accounts.reduce((s, a) => s + Math.max(a.share, 0), 0) || 1
  const totalRuns = accounts.reduce((s, a) => s + (o.recentRuns[a.id] ?? 0), 0)
  const deficit = (a: Account) => (o.recentRuns[a.id] ?? 0) - (totalRuns + 1) * (Math.max(a.share, 0) / totalShare)
  return byOrder.filter((a) => a.share > 0).sort((a, b) => deficit(a) - deficit(b))
}

export function pickAccount(accounts: Account[], usage: Record<string, AccountUsage>, o: PickOptions): Pick {
  let waitUntil: number | null = null
  for (const account of rank(accounts, o)) {
    const av = availability(account, usage[account.id], o.engine, o.now, o.usable(account))
    if (av.ok) return { account }
    if (av.until !== null && (waitUntil === null || av.until < waitUntil)) waitUntil = av.until
  }
  return { waitUntil }
}
