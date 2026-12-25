import { describe, expect, it } from 'vitest'
import { addDays, dateOf, daysBetween, graceEnd, isDay, monthGrid, weekday, weekOf } from './days'

const at = (text: string) => new Date(text).getTime()

describe('days', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-12-25', 0)).toBe('2026-12-25')
  })

  it('neither skips nor repeats a day when the clocks change', () => {
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25')
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26')
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28')
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29')
    expect(daysBetween('2026-10-20', '2026-10-30')).toBe(10)
    expect(daysBetween('2027-03-29', '2027-03-27')).toBe(-2)
  })

  it('knows the weekday and the week from Monday to Sunday', () => {
    expect(weekday('2026-12-25')).toBe(5)
    expect(weekday('2026-12-27')).toBe(0)
    expect(weekOf('2026-12-27')).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])
    expect(weekOf('2026-12-28')[0]).toBe('2026-12-28')
  })

  it('fills a month to whole weeks', () => {
    const grid = monthGrid('2026-12-25')
    expect(grid[0]).toBe('2026-11-30')
    expect(grid.at(-1)).toBe('2027-01-03')
    expect(grid.length % 7).toBe(0)
  })

  it('accepts only real dates', () => {
    expect(isDay('2026-12-25')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('2026-2-3')).toBe(false)
    expect(isDay('morgen')).toBe(false)
  })

  it('a day can be finished until noon of the next day, also when the clocks change', () => {
    expect(graceEnd('2026-12-25')).toBe(at('2026-12-26T12:00:00'))
    expect(graceEnd('2026-10-24')).toBe(at('2026-10-25T12:00:00'))
    expect(graceEnd('2027-03-27')).toBe(at('2027-03-28T12:00:00'))
    expect(dateOf('2026-12-25').getTime()).toBe(at('2026-12-25T00:00:00'))
  })
})
