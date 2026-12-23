import type { ClaudeLogin } from '../platform/types'
import type { Account, AccountUsage, Spend } from './types'

export function account(over: Partial<Account> & Pick<Account, 'id'>): Account {
  return {
    name: over.id,
    kind: 'subscription',
    enabled: true,
    order: 0,
    share: 50,
    weeklyReservePct: 10,
    dailyBudgetUsd: null,
    monthlyBudgetUsd: null,
    existingLogin: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  }
}

export function usage(over: Partial<AccountUsage> = {}): AccountUsage {
  return {
    fiveHour: null,
    weekly: null,
    blockedUntil: null,
    spend: {},
    checkedAt: null,
    error: null,
    ...over,
  }
}

export function login(over: Partial<ClaudeLogin> = {}): ClaudeLogin {
  return { email: 'alex@example.test', org: 'org-1', orgName: null, plan: 'max', expiresAt: null, ended: false, source: 'ensemble', ...over }
}

export function spend(day: string, usd: number): Spend {
  return { day, dayUsd: usd, month: day.slice(0, 7), monthUsd: usd }
}
