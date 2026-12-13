import { describe, expect, it } from 'vitest'
import { nextRun, previousRun, toCron } from './schedule'

const t = (s: string) => new Date(s).getTime()

describe('schedule', () => {
  it('daily on weekdays skips the weekend', () => {
    const s = { type: 'daily' as const, time: '07:30', days: [1, 2, 3, 4, 5] }
    expect(nextRun(s, t('2026-12-11T08:00:00'))).toBe(t('2026-12-14T07:30:00'))
    expect(nextRun(s, t('2026-12-14T07:00:00'))).toBe(t('2026-12-14T07:30:00'))
  })

  it('daily keeps local wall time across the DST change', () => {
    const s = { type: 'daily' as const, time: '07:30', days: [0, 1, 2, 3, 4, 5, 6] }
    expect(nextRun(s, t('2027-03-27T08:00:00'))).toBe(t('2027-03-28T07:30:00'))
    expect(new Date(nextRun(s, t('2027-03-28T08:00:00'))!).getHours()).toBe(7)
  })

  it('interval every 3 h between 09:00 and 18:00', () => {
    const s = { type: 'interval' as const, everyHours: 3, from: '09:00', to: '18:00', days: [4] }
    const runs: number[] = []
    let at = t('2026-12-10T00:00:00')
    for (let i = 0; i < 5; i++) runs.push((at = nextRun(s, at)!))
    expect(runs.slice(0, 4).map((r) => new Date(r).getHours())).toEqual([9, 12, 15, 18])
    expect(runs[4]).toBe(t('2026-12-17T09:00:00'))
  })

  it('previousRun finds the last due time', () => {
    const s = { type: 'daily' as const, time: '07:30', days: [1, 2, 3, 4, 5] }
    expect(previousRun(s, t('2026-12-14T07:00:00'))).toBe(t('2026-12-11T07:30:00'))
  })

  it('once in the past has no next run', () => {
    expect(nextRun({ type: 'once', at: t('2026-12-01T10:00:00') }, t('2026-12-11T10:00:00'))).toBeNull()
  })

  it('interval windows may cross midnight', () => {
    const s = { type: 'interval' as const, everyHours: 2, from: '22:00', to: '02:00', days: [0, 1, 2, 3, 4, 5, 6] }
    const runs: number[] = []
    let at = t('2026-12-10T21:00:00')
    for (let i = 0; i < 4; i++) runs.push((at = nextRun(s, at)!))
    expect(runs).toEqual([t('2026-12-10T22:00:00'), t('2026-12-11T00:00:00'), t('2026-12-11T02:00:00'), t('2026-12-11T22:00:00')])
    expect(previousRun(s, t('2026-12-11T01:00:00'))).toBe(t('2026-12-11T00:00:00'))
  })

  it('an interval from a time to the same time covers the whole day', () => {
    const s = { type: 'interval' as const, everyHours: 6, from: '06:30', to: '06:30', days: [0, 1, 2, 3, 4, 5, 6] }
    const runs: number[] = []
    let at = t('2026-12-10T06:00:00')
    for (let i = 0; i < 5; i++) runs.push((at = nextRun(s, at)!))
    expect(runs.map((r) => new Date(r).toTimeString().slice(0, 5))).toEqual(['06:30', '12:30', '18:30', '00:30', '06:30'])
  })

  it('days pick the calendar day of each run, like cron', () => {
    const s = { type: 'interval' as const, everyHours: 2, from: '22:00', to: '02:00', days: [5] }
    expect(nextRun(s, t('2026-12-10T23:00:00'))).toBe(t('2026-12-11T00:00:00'))
    expect(nextRun(s, t('2026-12-11T03:00:00'))).toBe(t('2026-12-11T22:00:00'))
    expect(nextRun(s, t('2026-12-11T23:00:00'))).toBe(t('2026-12-18T00:00:00'))
  })

  it('converts schedules to cron', () => {
    const vienna = 'Europe/Vienna'
    expect(toCron({ type: 'daily', time: '07:30', days: [1, 2, 3, 4, 5] }, vienna)).toBe('30 7 * * 1-5')
    expect(toCron({ type: 'daily', time: '20:05', days: [0, 6] }, vienna)).toBe('5 20 * * 0,6')
    expect(toCron({ type: 'interval', everyHours: 3, from: '09:00', to: '18:00', days: [1, 2, 3, 4, 5] }, vienna)).toBe('0 9,12,15,18 * * 1-5')
    expect(toCron({ type: 'interval', everyHours: 2, from: '22:15', to: '02:15', days: [0, 1, 2, 3, 4, 5, 6] }, vienna)).toBe('15 0,2,22 * * *')
    expect(toCron({ type: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }, vienna)).toBe('0 8 * * *')
  })

  it('a one-off run gets its wall time in the configured time zone', () => {
    const at = t('2026-12-24T15:00:00')
    expect(toCron({ type: 'once', at }, 'Europe/Vienna')).toBe('0 15 24 12 *')
    expect(toCron({ type: 'once', at }, 'America/New_York')).toBe('0 9 24 12 *')
    expect(toCron({ type: 'once', at: t('2026-12-31T23:30:00') }, 'Asia/Tokyo')).toBe('30 7 1 1 *')
  })
})
