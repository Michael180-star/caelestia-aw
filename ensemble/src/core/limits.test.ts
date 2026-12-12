import { describe, expect, it } from 'vitest'
import { addSpend, applyRateLimit, applyUsageSnapshot, emptyUsage, normalizeRateLimit } from './limits'

const now = new Date('2026-12-11T10:00:00').getTime()
const resetSec = Math.floor((now + 2 * 3_600_000) / 1000)

describe('limits', () => {
  it('rate-limit event fraction becomes percent and seconds become ms', () => {
    expect(normalizeRateLimit({ status: 'allowed_warning', rateLimitType: 'five_hour', utilization: 0.85, resetsAt: resetSec })).toEqual({
      status: 'allowed_warning',
      window: 'five_hour',
      utilization: 85,
      resetsAt: resetSec * 1000,
    })
  })

  it('seven_day variants map to weekly', () => {
    for (const t of ['seven_day', 'seven_day_opus', 'seven_day_sonnet']) expect(normalizeRateLimit({ status: 'allowed', rateLimitType: t }).window).toBe('weekly')
    expect(normalizeRateLimit({ status: 'allowed', rateLimitType: 'overage' }).window).toBe('other')
  })

  it('rejected five_hour sets blockedUntil', () => {
    const u = applyRateLimit(emptyUsage(now), normalizeRateLimit({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: resetSec }), now)
    expect(u.blockedUntil).toBe(resetSec * 1000)
    expect(u.fiveHour).toEqual({ utilization: 100, resetsAt: resetSec * 1000 })
  })

  it('rejected weekly sets weekly utilization to 100 without a five-hour block', () => {
    const u = applyRateLimit(emptyUsage(now), normalizeRateLimit({ status: 'rejected', rateLimitType: 'seven_day', resetsAt: resetSec }), now)
    expect(u.weekly).toEqual({ utilization: 100, resetsAt: resetSec * 1000 })
    expect(u.blockedUntil).toBeNull()
  })

  it('usage snapshot keeps percent and takes the highest weekly window', () => {
    const u = applyUsageSnapshot(
      emptyUsage(now),
      {
        five_hour: { utilization: 40, resets_at: '2026-12-11T12:00:00Z' },
        seven_day: { utilization: 55, resets_at: '2026-12-14T08:00:00Z' },
        seven_day_opus: { utilization: 71, resets_at: '2026-12-15T08:00:00Z' },
        seven_day_sonnet: null,
      },
      now,
    )
    expect(u.fiveHour).toEqual({ utilization: 40, resetsAt: Date.parse('2026-12-11T12:00:00Z') })
    expect(u.weekly).toEqual({ utilization: 71, resetsAt: Date.parse('2026-12-15T08:00:00Z') })
  })

  it('snapshot below the five-hour limit clears a block', () => {
    const blocked = { ...emptyUsage(now), blockedUntil: now + 60_000 }
    expect(applyUsageSnapshot(blocked, { five_hour: { utilization: 10, resets_at: null } }, now).blockedUntil).toBeNull()
  })

  it('addSpend rolls over day and month', () => {
    let u = addSpend(emptyUsage(now), 1.5, now)
    u = addSpend(u, 1, now)
    expect([u.dayUsd, u.monthUsd]).toEqual([2.5, 2.5])
    const tomorrow = new Date('2026-12-12T09:00:00').getTime()
    u = addSpend(u, 1, tomorrow)
    expect([u.day, u.dayUsd, u.monthUsd]).toEqual(['2026-12-12', 1, 3.5])
    const january = new Date('2027-01-01T09:00:00').getTime()
    expect(addSpend(u, 2, january)).toMatchObject({ dayUsd: 2, monthUsd: 2, month: '2027-01' })
  })
})
