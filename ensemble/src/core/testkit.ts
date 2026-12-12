import type { Account, AccountUsage } from './types'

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
    home: false,
    updatedAt: 0,
    ...over,
  }
}

export function usage(over: Partial<AccountUsage> = {}): AccountUsage {
  return {
    fiveHour: null,
    weekly: null,
    blockedUntil: null,
    day: '',
    dayUsd: 0,
    month: '',
    monthUsd: 0,
    checkedAt: null,
    error: null,
    ...over,
  }
}
