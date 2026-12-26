import type { Account, AccountKind, AccountUsage, Availability, Device, Distribution, Engine, Settings } from './types'
import type { ClaudeLogin, LoginRef } from '../platform/types'
import { nextMidnight, nextMonthStart, nextUtcMidnight } from './time'
import { cloudStartsToday, spentThisMonth, spentToday } from './limits'
import { uid } from './ids'

export interface Wait {
  waitUntil: number | null
  retry?: true
}

type Choice = { account: Account } | Wait

export const GITHUB_SECRET = 'github'
export const routineSecret = (accountId: string) => `routine:${accountId}`
export const DEFAULT_CLOUD_STARTS = 5
const PC_FRESH_MS = 5 * 60_000
const RENEW_MS = 5 * 86_400_000
const AWAY_MS = 7 * 86_400_000

const blocked = (reason: Availability['reason'], until: number | null = null): Availability => ({ ok: false, reason, until })
const OK: Availability = { ok: true, reason: null, until: null }

export const sooner = (a: Wait, b: Wait): Wait => (b.waitUntil !== null && (a.waitUntil === null || b.waitUntil < a.waitUntil) ? b : a)
const waitFor = (av: Availability): Wait => (av.reason === 'account' ? { waitUntil: av.until, retry: true } : { waitUntil: av.until })

export function newAccount(kind: AccountKind, name: string, accounts: Account[]): Account {
  const order = Math.max(-1, ...accounts.map((a) => a.order)) + 1
  return { id: uid('acc'), name, kind, enabled: true, order, share: 50, weeklyReservePct: 10, dailyBudgetUsd: null, monthlyBudgetUsd: null, existingLogin: false, createdAt: Date.now(), updatedAt: 0 }
}

export interface Access {
  secrets: Record<string, boolean>
  logins: ClaudeLogin[]
  chatgpt: string[]
}

export function sameLogin(a: { email?: string; org?: string | null }, b: { email?: string; org?: string | null }): boolean {
  return !!a.email && a.email.toLowerCase() === b.email?.toLowerCase() && (!a.org || !b.org || a.org === b.org)
}

export function loginRef(a: Account): LoginRef | null {
  return a.kind === 'subscription' && a.email ? { email: a.email, org: a.org ?? null } : null
}

export function loginFor(a: Account, logins: ClaudeLogin[]): ClaudeLogin | undefined {
  const mine = a.kind === 'subscription' ? logins.filter((l) => sameLogin(a, l)) : []
  const live = mine.filter((l) => !l.ended)
  return live.find((l) => l.source === 'ensemble') ?? live[0] ?? mine[0]
}

export function usableHere(a: Account, s: Access): boolean {
  if (a.kind === 'chatgpt') return s.chatgpt.includes(a.id)
  return s.secrets[a.id] === true || loginFor(a, s.logins)?.ended === false
}

export const around = (d: Device, now: number) => now - d.seenAt < AWAY_MS

export function onlyOn(a: Account, s: { devices: Record<string, Device>; deviceId: string }, now: number): Device | null {
  const own = a.kind === 'subscription' && a.existingLogin && !a.email && a.device && a.device !== s.deviceId ? s.devices[a.device] : undefined
  return own && around(own, now) ? own : null
}

export function renewals(accounts: Account[], s: Access, now: number): { account: Account; login: ClaudeLogin }[] {
  return accounts.flatMap((account) => {
    const login = account.enabled && !account.deletedAt ? loginFor(account, s.logins) : undefined
    if (!login) return []
    const due = login.ended ? !usableHere(account, s) : login.expiresAt !== null && login.expiresAt - now < RENEW_MS
    return due ? [{ account, login }] : []
  })
}

export function cloudReady(a: Account, secrets: Record<string, boolean>): boolean {
  if (a.deletedAt || a.kind === 'api') return false
  return a.kind === 'chatgpt' ? !!a.cloud?.testedAt : !!a.cloud?.routineId && secrets[routineSecret(a.id)] === true
}

export function cloudCount(s: { accounts: Account[]; usage: Record<string, AccountUsage>; secrets: Record<string, boolean> }, kind?: AccountKind): { ready: number; total: number } {
  const counted = s.accounts.filter((a) => a.enabled && !a.deletedAt && a.kind !== 'api' && (!kind || a.kind === kind))
  return { ready: counted.filter((a) => cloudReady(a, s.secrets) && !s.usage[a.id]?.cloudError).length, total: counted.length }
}

export const usableFor = (engine: Engine, a: Account, s: Access) => (engine === 'cloud' ? cloudReady(a, s.secrets) : usableHere(a, s))

export function availability(a: Account, u: AccountUsage | undefined, engine: Engine, now: number, usable: boolean, warm = false): Availability {
  if (!a.enabled) return blocked('disabled')
  if (engine === 'cloud' && a.kind === 'api') return blocked('engine')
  if (!usable) return blocked(engine === 'cloud' ? 'no-cloud' : a.kind === 'api' ? 'no-secret' : 'login')
  if (!u) return OK
  if (engine === 'cloud') {
    if (u.cloudError) return blocked('no-cloud')
    if (!warm && u.cloudBlockedUntil && u.cloudBlockedUntil > now) return blocked('limit', u.cloudBlockedUntil)
    if (!warm && a.kind === 'subscription' && cloudStartsToday(u, now) >= (a.cloud?.startsPerDay ?? DEFAULT_CLOUD_STARTS)) return blocked('cloud-starts', nextUtcMidnight(now))
  } else if (u.error && u.errorUntil && u.errorUntil > now) return blocked('account', u.errorUntil)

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
  standIn?: boolean
}

export function headroom(a: Account, u: AccountUsage | undefined, now: number): number {
  const w = u?.weekly
  const used = w && (w.resetsAt === null || w.resetsAt > now) ? w.utilization : 0
  return 100 - a.weeklyReservePct - used
}

export const chatgpts = (accounts: Account[]) => accounts.filter((a) => a.kind === 'chatgpt' && !a.deletedAt).sort((a, b) => a.order - b.order)

function rank(accounts: Account[], o: PickOptions): Account[] {
  return [...rankClaude(accounts, o), ...(o.engine === 'cloud' && o.standIn ? chatgpts(accounts) : [])]
}

function rankClaude(accounts: Account[], o: PickOptions): Account[] {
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
  let wait: Wait = { waitUntil: null }
  for (const account of rank(accounts, { ...o, usage })) {
    const av = availability(account, usage[account.id], o.engine, o.now, o.usable(account), o.warm?.(account) ?? false)
    if (av.ok) return { account }
    wait = sooner(wait, waitFor(av))
  }
  return wait
}

export interface ExecutorOptions {
  accounts: Account[]
  usage: Record<string, AccountUsage>
  settings: Pick<Settings, 'executor' | 'executorFallback' | 'permission' | 'terminal'>
  now: number
  usable: (a: Account) => boolean
}

export function executorFor(o: ExecutorOptions): Choice | null {
  const { executor, executorFallback, permission, terminal } = o.settings
  if (!executor || !terminal || permission === 'ask-always') return null
  let wait: Wait = { waitUntil: null }
  for (const account of chatgpts(o.accounts)) {
    const av = availability(account, o.usage[account.id], 'local', o.now, o.usable(account))
    if (av.ok) return { account }
    wait = sooner(wait, waitFor(av))
  }
  return executorFallback === 'wait' && wait.waitUntil !== null ? wait : null
}

export function pcOnline(devices: Record<string, Device>, now: number): boolean {
  return Object.values(devices).some((d) => d.kind === 'desktop' && d.freeSubscription && now - d.seenAt < PC_FRESH_MS)
}
