import { describe, expect, it } from 'vitest'
import { availability, cloudReady, executorFor, pickAccount, routineSecret, usableHere, type ExecutorOptions, type PickOptions } from './accounts'
import { account, spend, usage } from './testkit'

const now = new Date('2026-12-11T10:00:00').getTime()
const hour = 3_600_000
const opts = (over: Partial<PickOptions> = {}): PickOptions => ({
  engine: 'local',
  now,
  distribution: 'subscriptions-first',
  usable: () => true,
  recentRuns: {},
  ...over,
})

describe('availability', () => {
  it('weekly reserve blocks at 100 - reservePct', () => {
    const a = account({ id: 'max', weeklyReservePct: 10 })
    const resetsAt = now + 48 * hour
    expect(availability(a, usage({ weekly: { utilization: 90, resetsAt } }), 'local', now, true)).toEqual({
      ok: false,
      reason: 'weekly-reserve',
      until: resetsAt,
    })
    expect(availability(a, usage({ weekly: { utilization: 89.9, resetsAt } }), 'local', now, true).ok).toBe(true)
  })

  it('weekly block ends once the window has reset', () => {
    const a = account({ id: 'max' })
    expect(availability(a, usage({ weekly: { utilization: 100, resetsAt: now - 1 } }), 'local', now, true).ok).toBe(true)
  })

  it('five-hour block lifts after resetsAt', () => {
    const a = account({ id: 'pro' })
    expect(availability(a, usage({ blockedUntil: now + hour }), 'local', now, true)).toMatchObject({ reason: 'limit', until: now + hour })
    expect(availability(a, usage({ blockedUntil: now - 1 }), 'local', now, true).ok).toBe(true)
    expect(availability(a, usage({ fiveHour: { utilization: 100, resetsAt: now + hour } }), 'local', now, true).reason).toBe('limit')
  })

  it('api daily budget blocks until next local midnight', () => {
    const a = account({ id: 'key', kind: 'api', dailyBudgetUsd: 5 })
    const av = availability(a, usage({ spend: { pc: spend('2026-12-11', 3), phone: spend('2026-12-11', 2) } }), 'local', now, true)
    expect(av).toEqual({ ok: false, reason: 'daily-budget', until: new Date('2026-12-12T00:00:00').getTime() })
    expect(availability(a, usage({ spend: { pc: spend('2026-12-10', 50) } }), 'local', now, true).ok).toBe(true)
  })

  it('monthly budget blocks until first of next month', () => {
    const a = account({ id: 'key', kind: 'api', monthlyBudgetUsd: 40 })
    const av = availability(a, usage({ spend: { pc: { ...spend('2026-12-01', 0), monthUsd: 41 } } }), 'local', now, true)
    expect(av).toEqual({ ok: false, reason: 'monthly-budget', until: new Date('2027-01-01T00:00:00').getTime() })
  })

  it('a local login works only on its own PC, everything else needs a secret here', () => {
    const login = account({ id: 'pc', existingLogin: true, device: 'pc-1' })
    expect(usableHere(login, {}, 'pc-1')).toBe(true)
    expect(usableHere(login, { pc: true }, 'pc-2')).toBe(false)
    expect(availability(login, undefined, 'local', now, false).reason).toBe('elsewhere')
    expect(usableHere(account({ id: 'tok' }), { tok: true }, 'phone')).toBe(true)
    expect(availability(account({ id: 'tok' }), undefined, 'local', now, false).reason).toBe('no-secret')
  })
})

describe('cloud availability', () => {
  const pro = account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 2 } })
  const today = (count: number) => ({ day: '2026-12-11', count })

  it('needs the routine and its token on this device, and only subscriptions qualify', () => {
    expect(cloudReady(pro, { [routineSecret('pro')]: true })).toBe(true)
    expect(cloudReady(pro, {})).toBe(false)
    expect(cloudReady(account({ id: 'pro' }), { [routineSecret('pro')]: true })).toBe(false)
    expect(availability(account({ id: 'key', kind: 'api' }), undefined, 'cloud', now, true).reason).toBe('engine')
    expect(availability(pro, undefined, 'cloud', now, false).reason).toBe('no-cloud')
  })

  it('runs out of starts for the UTC day, counted on every device, unless a run is already awake', () => {
    const used = usage({ cloudStarts: { pc: today(1), phone: today(1) } })
    expect(availability(pro, used, 'cloud', now, true)).toEqual({ ok: false, reason: 'cloud-starts', until: Date.UTC(2026, 11, 12) })
    expect(availability(pro, used, 'cloud', now, true, true).ok).toBe(true)
    expect(availability(pro, usage({ cloudStarts: { pc: { day: '2026-12-10', count: 9 } } }), 'cloud', now, true).ok).toBe(true)
  })

  it('a refused token stops the cloud, a rate limit pauses it, and the weekly reserve still counts', () => {
    expect(availability(pro, usage({ cloudError: 'token' }), 'cloud', now, true).reason).toBe('no-cloud')
    expect(availability(pro, usage({ cloudBlockedUntil: now + hour }), 'cloud', now, true)).toMatchObject({ reason: 'limit', until: now + hour })
    expect(availability(pro, usage({ cloudBlockedUntil: now + hour }), 'cloud', now, true, true).ok).toBe(true)
    expect(availability(pro, usage({ weekly: { utilization: 95, resetsAt: now + 48 * hour } }), 'cloud', now, true, true).reason).toBe('weekly-reserve')
    expect(availability(pro, usage({ error: 'authentication_failed' }), 'cloud', now, true).ok).toBe(true)
  })
})

describe('pickAccount', () => {
  it('the cloud picks a subscription, never an api key or chatgpt', () => {
    const accounts = [account({ id: 'key', kind: 'api' }), account({ id: 'gpt', kind: 'chatgpt', order: 1 }), account({ id: 'pro', order: 2 })]
    expect(pickAccount(accounts, {}, opts({ engine: 'cloud' }))).toEqual({ account: accounts[2] })
    expect(pickAccount(accounts.slice(0, 2), {}, opts({ engine: 'cloud' }))).toEqual({ waitUntil: null })
    expect(pickAccount(accounts.slice(1), {}, opts())).toEqual({ account: accounts[2] })
  })

  it('prefers a subscription whose cloud run is already awake', () => {
    const accounts = [account({ id: 'a' }), account({ id: 'b', order: 1 })]
    expect(pickAccount(accounts, {}, opts({ engine: 'cloud', warm: (a) => a.id === 'b' }))).toEqual({ account: accounts[1] })
  })

  it('subscriptions-first prefers subscriptions over api', () => {
    const accounts = [account({ id: 'key', kind: 'api', order: 0 }), account({ id: 'max', order: 1 })]
    expect(pickAccount(accounts, {}, opts())).toEqual({ account: accounts[1] })
  })

  it('moves on to the next subscription when the first is at its limit', () => {
    const accounts = [account({ id: 'pro', order: 0 }), account({ id: 'max', order: 1 })]
    const u = { pro: usage({ blockedUntil: now + hour }) }
    expect(pickAccount(accounts, u, opts())).toEqual({ account: accounts[1] })
  })

  it('ordered respects order', () => {
    const accounts = [account({ id: 'b', kind: 'api', order: 1 }), account({ id: 'a', order: 2 }), account({ id: 'c', kind: 'api', order: 0 })]
    expect(pickAccount(accounts, {}, opts({ distribution: 'ordered' }))).toEqual({ account: accounts[2] })
  })

  it('balanced picks the account furthest below its share', () => {
    const accounts = [account({ id: 'a', share: 75 }), account({ id: 'b', share: 25, order: 1 })]
    expect(pickAccount(accounts, {}, opts({ distribution: 'balanced', recentRuns: { a: 3, b: 0 } }))).toEqual({ account: accounts[1] })
    expect(pickAccount(accounts, {}, opts({ distribution: 'balanced', recentRuns: { a: 2, b: 1 } }))).toEqual({ account: accounts[0] })
  })

  it('waitUntil is the earliest reset among blocked accounts', () => {
    const accounts = [account({ id: 'pro' }), account({ id: 'max', order: 1 }), account({ id: 'key', kind: 'api', order: 2, dailyBudgetUsd: 1 })]
    const u = {
      pro: usage({ blockedUntil: now + 3 * hour }),
      max: usage({ weekly: { utilization: 95, resetsAt: now + 2 * hour } }),
      key: usage({ spend: { pc: spend('2026-12-11', 2) } }),
    }
    expect(pickAccount(accounts, u, opts())).toEqual({ waitUntil: now + 2 * hour })
  })

  it('waitUntil is null when nothing could ever run', () => {
    expect(pickAccount([], {}, opts())).toEqual({ waitUntil: null })
    const accounts = [account({ id: 'off', enabled: false }), account({ id: 'tok', order: 1 })]
    expect(pickAccount(accounts, {}, opts({ usable: () => false }))).toEqual({ waitUntil: null })
  })
})

describe('executorFor', () => {
  const gpt = (over: Partial<Parameters<typeof account>[0]> = {}) => account({ id: 'gpt', kind: 'chatgpt', existingLogin: true, device: 'pc-1', ...over })
  const o = (over: Partial<ExecutorOptions> = {}): ExecutorOptions => ({
    accounts: [account({ id: 'pro' }), gpt()],
    usage: {},
    settings: { executor: true, executorFallback: 'claude', permission: 'auto', terminal: true },
    now,
    usable: () => true,
    ...over,
  })

  it('hands the doing to a free ChatGPT account', () => {
    expect(executorFor(o())).toEqual({ account: gpt() })
  })

  it('leaves Claude alone when the setting, the terminal or „Immer fragen“ say so', () => {
    expect(executorFor(o({ settings: { executor: false, executorFallback: 'claude', permission: 'auto', terminal: true } }))).toBeNull()
    expect(executorFor(o({ settings: { executor: true, executorFallback: 'claude', permission: 'auto', terminal: false } }))).toBeNull()
    expect(executorFor(o({ settings: { executor: true, executorFallback: 'claude', permission: 'ask-always', terminal: true } }))).toBeNull()
    expect(executorFor(o({ accounts: [account({ id: 'pro' })] }))).toBeNull()
  })

  it('skips accounts that are off, gone or logged in on another PC', () => {
    expect(executorFor(o({ accounts: [gpt({ enabled: false })] }))).toBeNull()
    expect(executorFor(o({ accounts: [gpt({ deletedAt: 1 })] }))).toBeNull()
    expect(executorFor(o({ usable: () => false }))).toBeNull()
  })

  it('takes the next ChatGPT account when the first is at its limit', () => {
    const second = gpt({ id: 'gpt2', order: 1 })
    const picked = executorFor(o({ accounts: [gpt(), second], usage: { gpt: usage({ blockedUntil: now + hour }) } }))
    expect(picked).toEqual({ account: second })
  })

  it('lets Claude take over at the limit, or waits for the reset when asked to', () => {
    const at = { gpt: usage({ weekly: { utilization: 95, resetsAt: now + 5 * hour } }) }
    expect(executorFor(o({ usage: at }))).toBeNull()
    expect(executorFor(o({ usage: at, settings: { executor: true, executorFallback: 'wait', permission: 'auto', terminal: true } }))).toEqual({ waitUntil: now + 5 * hour })
  })

  it('does not wait for an account that only needs a new login', () => {
    const wait = { executor: true, executorFallback: 'wait' as const, permission: 'auto' as const, terminal: true }
    expect(executorFor(o({ usage: { gpt: usage({ error: 'login' }) }, settings: wait }))).toBeNull()
  })
})

describe('chatgpt availability', () => {
  it('works on the PC with the subscription limits and never in the cloud', () => {
    const a = account({ id: 'gpt', kind: 'chatgpt', existingLogin: true, device: 'pc-1' })
    expect(availability(a, undefined, 'local', now, true).ok).toBe(true)
    expect(availability(a, usage({ weekly: { utilization: 91, resetsAt: now + hour } }), 'local', now, true).reason).toBe('weekly-reserve')
    expect(availability(a, undefined, 'cloud', now, true).reason).toBe('engine')
  })
})
