import { describe, expect, it } from 'vitest'
import { availability, cloudCount, cloudReady, executorFor, loginFor, onlyOn, pickAccount, renewals, routineSecret, usableHere, type Access, type ExecutorOptions, type PickOptions } from './accounts'
import { account, login, spend, usage } from './testkit'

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

  it('a refused login pauses the account until the next try, not forever', () => {
    const refused = usage({ error: 'authentication_failed', errorUntil: now + 60_000 })
    expect(availability(account({ id: 'pro' }), refused, 'local', now, true)).toEqual({ ok: false, reason: 'account', until: now + 60_000 })
    expect(availability(account({ id: 'pro' }), refused, 'local', now + 60_000, true).ok).toBe(true)
    expect(availability(account({ id: 'pro' }), usage({ error: 'authentication_failed' }), 'local', now, true).ok).toBe(true)
  })

  it('without a sign-in here an account says so, and an API key says that the key is missing', () => {
    expect(availability(account({ id: 'pro' }), undefined, 'local', now, false).reason).toBe('login')
    expect(availability(account({ id: 'gpt', kind: 'chatgpt' }), undefined, 'local', now, false).reason).toBe('login')
    expect(availability(account({ id: 'key', kind: 'api' }), undefined, 'local', now, false).reason).toBe('no-secret')
  })
})

describe('signed in here', () => {
  const here = (over: Partial<Access> = {}): Access => ({ secrets: {}, logins: [], chatgpt: [], ...over })
  const pro = account({ id: 'pro', email: 'Alex@example.test', org: 'org-1', existingLogin: true, device: 'laptop' })

  it('an account works wherever its e-mail is signed in, no matter which device signed in last', () => {
    expect(usableHere(pro, here({ logins: [login()] }))).toBe(true)
    expect(usableHere({ ...pro, org: undefined }, here({ logins: [login()] }))).toBe(true)
    expect(usableHere(pro, here())).toBe(false)
    expect(usableHere(pro, here({ logins: [login({ email: 'mia@example.test' })] }))).toBe(false)
    expect(usableHere(pro, here({ logins: [login({ org: 'org-2' })] }))).toBe(false)
    expect(usableHere(account({ id: 'x' }), here({ logins: [login()] }))).toBe(false)
  })

  it('a login that has ended no longer counts, one of Claude Code on this PC still does', () => {
    const ended = login({ ended: true })
    const own = login({ source: 'pc' })
    expect(usableHere(pro, here({ logins: [ended] }))).toBe(false)
    expect(usableHere(pro, here({ logins: [ended, own] }))).toBe(true)
    expect(loginFor(pro, [ended, own])).toBe(own)
    expect(loginFor(pro, [own, login()])).toEqual(login())
    expect(loginFor(pro, [ended])).toBe(ended)
  })

  it('an entry from before the e-mail login belongs to its own computer as long as that one is around', () => {
    const laptop = { id: 'laptop', name: 'Laptop', kind: 'desktop' as const, seenAt: now - hour, freeSubscription: true }
    const old = account({ id: 'old', existingLogin: true, device: 'laptop' })
    const s = { devices: { laptop }, deviceId: 'pc' }
    expect(onlyOn(old, s, now)).toBe(laptop)
    expect(onlyOn({ ...old, email: 'alex@example.test' }, s, now)).toBeNull()
    expect(onlyOn({ ...old, device: 'pc' }, s, now)).toBeNull()
    expect(onlyOn({ ...old, existingLogin: false }, s, now)).toBeNull()
    expect(onlyOn({ ...old, kind: 'chatgpt' }, s, now)).toBeNull()
    expect(onlyOn(old, { ...s, devices: {} }, now)).toBeNull()
    expect(onlyOn(old, s, now + 7 * 24 * hour)).toBeNull()
  })

  it('a saved token or key works without a login', () => {
    expect(usableHere(account({ id: 'tok' }), here({ secrets: { tok: true } }))).toBe(true)
    expect(usableHere(account({ id: 'key', kind: 'api' }), here({ secrets: { key: true } }))).toBe(true)
    expect(usableHere(account({ id: 'key', kind: 'api' }), here())).toBe(false)
  })

  it('asks for a new sign-in shortly before a login ends and after it has ended', () => {
    const day = 24 * hour
    const due = (l: Parameters<typeof login>[0], over: Partial<typeof pro> = {}, secrets = {}) => renewals([{ ...pro, ...over }], here({ logins: [login(l)], secrets }), now).map((r) => r.login.ended)
    expect(due({ expiresAt: now + 6 * day })).toEqual([])
    expect(due({ expiresAt: now + 4 * day })).toEqual([false])
    expect(due({ expiresAt: now - day })).toEqual([false])
    expect(due({ ended: true })).toEqual([true])
    expect(due({ ended: true, email: 'mia@example.test' })).toEqual([])
    expect(due({ ended: true }, { enabled: false })).toEqual([])
    expect(due({ ended: true }, { deletedAt: 1 })).toEqual([])
    expect(due({ ended: true }, {}, { pro: true })).toEqual([])
  })

  it('ChatGPT works on every PC that signed in to it', () => {
    const gpt = account({ id: 'gpt', kind: 'chatgpt', existingLogin: true, device: 'laptop' })
    expect(usableHere(gpt, here({ chatgpt: ['gpt'] }))).toBe(true)
    expect(usableHere(gpt, here())).toBe(false)
  })
})

describe('cloud availability', () => {
  const pro = account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 2 } })
  const today = (count: number) => ({ day: '2026-12-11', count })

  it('needs the routine and its token on this device, and only subscriptions qualify', () => {
    expect(cloudReady(pro, { [routineSecret('pro')]: true })).toBe(true)
    expect(cloudReady(pro, {})).toBe(false)
    expect(cloudReady(account({ id: 'pro' }), { [routineSecret('pro')]: true })).toBe(false)
    expect(cloudReady({ ...pro, cloud: { testedAt: now } }, { [routineSecret('pro')]: true })).toBe(false)
    expect(availability(account({ id: 'key', kind: 'api' }), undefined, 'cloud', now, true).reason).toBe('engine')
    expect(availability(pro, undefined, 'cloud', now, false).reason).toBe('no-cloud')
  })

  it('counts which subscriptions are ready, ChatGPT included, and leaves out what is switched off', () => {
    const accounts = [pro, account({ id: 'max' }), account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: now } }), account({ id: 'key', kind: 'api' }), account({ id: 'old', deletedAt: now }), account({ id: 'off', enabled: false })]
    const s = { accounts, usage: {}, secrets: { [routineSecret('pro')]: true } }
    expect(cloudCount(s)).toEqual({ ready: 2, total: 3 })
    expect(cloudCount(s, 'subscription')).toEqual({ ready: 1, total: 2 })
    expect(cloudCount(s, 'chatgpt')).toEqual({ ready: 1, total: 1 })
    expect(cloudCount({ ...s, usage: { gpt: usage({ cloudError: 'rights' }) } })).toEqual({ ready: 1, total: 3 })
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
  it('the cloud picks a subscription, never an api key', () => {
    const accounts = [account({ id: 'key', kind: 'api' }), account({ id: 'gpt', kind: 'chatgpt', order: 1 }), account({ id: 'pro', order: 2 })]
    expect(pickAccount(accounts, {}, opts({ engine: 'cloud' }))).toEqual({ account: accounts[2] })
    expect(pickAccount(accounts.slice(0, 2), {}, opts({ engine: 'cloud' }))).toEqual({ waitUntil: null })
    expect(pickAccount(accounts.slice(1), {}, opts())).toEqual({ account: accounts[2] })
  })

  it('ChatGPT stands in for Claude in the cloud, after every Claude account and never on the PC', () => {
    const accounts = [account({ id: 'gpt', kind: 'chatgpt' }), account({ id: 'pro', order: 1 }), account({ id: 'max', order: 2 })]
    const full = usage({ blockedUntil: now + hour })
    const pick = (blocked: string[], over: Partial<PickOptions> = {}) => pickAccount(accounts, Object.fromEntries(blocked.map((id) => [id, full])), opts({ engine: 'cloud', standIn: true, ...over }))
    for (const distribution of ['subscriptions-first', 'ordered', 'balanced'] as const) {
      expect(pick(['pro'], { distribution })).toMatchObject({ account: { id: 'max' } })
      expect(pick(['pro', 'max'], { distribution })).toMatchObject({ account: { id: 'gpt' } })
    }
    expect(pick(['pro', 'max'], { standIn: false })).toEqual({ waitUntil: now + hour })
    expect(pick(['pro', 'max'], { engine: 'local' })).toEqual({ waitUntil: now + hour })
    expect(pick(['pro', 'max', 'gpt'])).toEqual({ waitUntil: now + hour })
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
    expect(executorFor(o({ usable: () => false, settings: wait }))).toBeNull()
  })
})

describe('chatgpt availability', () => {
  it('works in the cloud once a test went through, on every device', () => {
    const a = account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: now } })
    expect(cloudReady(a, {})).toBe(true)
    expect(cloudReady({ ...a, cloud: undefined }, {})).toBe(false)
    expect(cloudReady({ ...a, deletedAt: now }, {})).toBe(false)
    expect(availability(a, usage({ cloudStarts: { pc: { day: '2026-12-11', count: 99 } } }), 'cloud', now, true).ok).toBe(true)
    expect(availability(a, usage({ cloudError: 'rights' }), 'cloud', now, true).reason).toBe('no-cloud')
    expect(availability(a, usage({ cloudBlockedUntil: now + hour }), 'cloud', now, true)).toMatchObject({ reason: 'limit', until: now + hour })
  })

  it('has the same limits on the PC and in the cloud', () => {
    const a = account({ id: 'gpt', kind: 'chatgpt', existingLogin: true, device: 'pc-1' })
    expect(availability(a, undefined, 'local', now, true).ok).toBe(true)
    for (const engine of ['local', 'cloud'] as const) expect(availability(a, usage({ weekly: { utilization: 91, resetsAt: now + hour } }), engine, now, true).reason).toBe('weekly-reserve')
  })
})
