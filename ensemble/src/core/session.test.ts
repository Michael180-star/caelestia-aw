import { describe, expect, it } from 'vitest'
import { isWarm, keepSession, type SessionMark } from './session'

const MIN = 60_000
const mark = (over: Partial<SessionMark> = {}): SessionMark => ({ at: 0, size: 60_000, gear: 'lean', account: 'a', system: 'x', ...over })
const next = { now: 2 * MIN, account: 'a', gear: 'lean', system: 'x', small: 14_000 } as const

describe('going on with a session', () => {
  it('is cheap right after the last answer, however long the talk was', () => {
    expect(keepSession(mark(), next)).toBe(true)
    expect(isWarm(mark(), next.now, 'a')).toBe(true)
  })

  it('costs too much once the cache is gone, unless the talk was short', () => {
    expect(keepSession(mark(), { ...next, now: 6 * MIN })).toBe(false)
    expect(keepSession(mark({ size: 12_000 }), { ...next, now: 6 * MIN })).toBe(true)
    expect(keepSession(mark({ size: 12_000 }), { ...next, now: 9 * 24 * 60 * MIN })).toBe(true)
  })

  it('has no cache to use on another account or with more tools', () => {
    expect(keepSession(mark(), { ...next, account: 'b' })).toBe(false)
    expect(keepSession(mark(), { ...next, gear: 'links' })).toBe(false)
    expect(keepSession(mark({ gear: 'links' }), next)).toBe(true)
  })

  it('starts fresh when what Claude should know has changed, or nothing is known about it', () => {
    expect(keepSession(mark({ size: 9000 }), { ...next, system: 'y' })).toBe(false)
    expect(keepSession(undefined, next)).toBe(false)
  })
})
