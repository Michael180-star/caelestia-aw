import { describe, expect, it } from 'vitest'
import { account, usage } from '../testkit'
import type { Account, AccountUsage } from '../types'
import { helper } from './team'

const HOUR = 3_600_000
const now = Date.parse('2026-12-28T10:00:00')
const gpt = (over: Partial<Account> = {}) => account({ id: 'gpt', kind: 'chatgpt', order: 2, cloud: { testedAt: 1 }, ...over })
const docs = (accounts: Account[], used: Record<string, AccountUsage> = {}, settings: object = { executor: true }) => ({
  'state/accounts.json': JSON.stringify({ accounts, usage: used }),
  'state/settings.json': JSON.stringify(settings),
})

describe('ChatGPT as helper in the cloud', () => {
  it('is there when its cloud access was tested and it has something left', () => {
    expect(helper(docs([account({ id: 'pro' }), gpt()]), now)).toBe('gpt')
    expect(helper(docs([gpt({ id: 'b', order: 5 }), gpt({ id: 'a', order: 1 })]), now)).toBe('a')
  })

  it.each<[string, Account, AccountUsage | undefined]>([
    ['not tested', gpt({ cloud: undefined }), undefined],
    ['switched off', gpt({ enabled: false }), undefined],
    ['removed', gpt({ deletedAt: now }), undefined],
    ['silent lately', gpt(), usage({ cloudBlockedUntil: now + HOUR })],
    ['without the right to open pull requests', gpt(), usage({ cloudError: 'rights' })],
    ['at its weekly limit', gpt(), usage({ weekly: { utilization: 95, resetsAt: now + HOUR } })],
  ])('is not there when it is %s', (_, a, u) => {
    expect(helper(docs([a], u && { gpt: u }), now)).toBeNull()
  })

  it('is left alone when Claude shall do everything itself, and when nothing is known yet', () => {
    expect(helper(docs([gpt()], {}, { executor: false }), now)).toBeNull()
    expect(helper({ 'state/accounts.json': null, 'state/settings.json': null }, now)).toBeNull()
  })
})
