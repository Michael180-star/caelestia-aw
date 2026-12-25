import { describe, expect, it } from 'vitest'
import type { DayResult, PlanItem } from '../types'
import { addDays, daysFrom } from './days'
import { closeDays, linkOf, markOf, resultOf, streakOf } from './streak'
import { item, planState, series } from './testkit'

const MON = '2026-12-28'
const at = (text: string) => new Date(text).getTime()
const one = (over: Partial<PlanItem> = {}) => planState({ items: [item({ title: 'A', day: MON, ...over })] })
const run = (from: string, results: string): Record<string, DayResult> =>
  Object.fromEntries(daysFrom(from, results.length).flatMap((day, i) => (results[i] === '.' ? [] : [[day, results[i] === 'k' ? 'kept' : 'missed'] as const])))

describe('one day', () => {
  it('stays open until noon of the next day, then it is missed', () => {
    expect(resultOf(one(), MON, at('2026-12-28T20:00'))).toBe('open')
    expect(resultOf(one(), MON, at('2026-12-29T11:59'))).toBe('open')
    expect(resultOf(one(), MON, at('2026-12-29T12:00'))).toBe('missed')
  })

  it('is kept with the last tick, also when that comes the next morning', () => {
    const later = at('2027-01-05T09:00')
    expect(resultOf(one({ doneAt: at('2026-12-28T20:00') }), MON, at('2026-12-28T20:01'))).toBe('kept')
    expect(resultOf(one({ doneAt: at('2026-12-27T20:00') }), MON, later)).toBe('kept')
    expect(resultOf(one({ doneAt: at('2026-12-29T11:00') }), MON, later)).toBe('kept')
    expect(resultOf(one({ doneAt: at('2026-12-29T12:30') }), MON, later)).toBe('missed')
  })

  it('does not count without anything to tick', () => {
    expect(resultOf(planState(), MON, at('2027-01-05T09:00'))).toBeNull()
    expect(resultOf(one({ kind: 'test' }), MON, at('2027-01-05T09:00'))).toBeNull()
  })

  it('an untouched series entry counts too', () => {
    expect(resultOf(planState({ series: [series({ title: 'Training', days: [1] })] }), MON, at('2026-12-29T13:00'))).toBe('missed')
  })

  it('an overdue thing moved on leaves its day missed, unless it gets done in time', () => {
    const moved = { day: '2026-12-29', slips: [MON] }
    expect(resultOf(one(moved), MON, at('2026-12-29T09:00'))).toBe('open')
    expect(resultOf(one(moved), MON, at('2026-12-29T12:00'))).toBe('missed')
    expect(resultOf(one({ ...moved, doneAt: at('2026-12-29T10:00') }), MON, at('2026-12-29T12:00'))).toBe('kept')
  })

  it('deleting in time takes a thing out, afterwards it does not', () => {
    const now = at('2027-01-05T09:00')
    expect(resultOf(one({ deletedAt: at('2026-12-29T11:00') }), MON, now)).toBeNull()
    expect(resultOf(one({ deletedAt: at('2026-12-29T13:00') }), MON, now)).toBe('missed')
  })
})

describe('closing days', () => {
  const now = at('2026-12-31T09:00')
  const s = planState({
    items: [
      item({ title: 'alt', day: '2026-11-20' }),
      item({ title: 'geschafft', day: MON, doneAt: at('2026-12-28T20:00') }),
      item({ title: 'offen', day: '2026-12-29' }),
      item({ title: 'gestern', day: '2026-12-30' }),
      item({ title: 'heute', day: '2026-12-31', doneAt: at('2026-12-31T08:00') }),
    ],
  })

  it('writes finished days, and missed ones only after a sync that came later', () => {
    expect(closeDays(s, now, at('2026-12-30T11:00'))).toEqual({ [MON]: 'kept' })
    expect(closeDays(s, now, at('2026-12-30T12:30'))).toEqual({ [MON]: 'kept', '2026-12-29': 'missed' })
    expect(closeDays({ ...s, streak: { [MON]: 'kept', '2026-12-29': 'missed' } }, now, Infinity)).toEqual({})
  })

  it('a tick that arrives late from the phone still counts, a kept day never falls back', () => {
    const late = planState({ items: [item({ title: 'offen', day: '2026-12-29', doneAt: at('2026-12-29T21:00') })], streak: { '2026-12-29': 'missed' } })
    expect(closeDays(late, now, Infinity)).toEqual({ '2026-12-29': 'kept' })
    const undone = planState({ items: [item({ title: 'offen', day: '2026-12-29' })], streak: { '2026-12-29': 'kept' } })
    expect(closeDays(undone, now, Infinity)).toEqual({})
  })
})

describe('the streak', () => {
  const today = '2026-12-31'
  const noon = at('2026-12-31T12:00')
  const of = (results: string, items: PlanItem[] = []) => streakOf(planState({ streak: run(addDays(today, -results.length), results), items }), noon)

  it('counts kept days in a row and steps over free ones', () => {
    expect(of('kk..k')).toMatchObject({ current: 3, best: 3, shields: 0, saved: [], reached: 3, next: 7 })
    expect(of('kkkmkk')).toMatchObject({ current: 2, best: 3, reached: 3, next: 3 })
    expect(of('')).toMatchObject({ current: 0, best: 0, reached: 0, next: 3 })
  })

  it('seven in a row earn a shield that saves the streak once', () => {
    expect(of('kkkkkkk')).toMatchObject({ current: 7, shields: 1 })
    expect(of('kkkkkkkmk')).toMatchObject({ current: 8, shields: 0, saved: [addDays(today, -2)] })
    expect(of('kkkkkkkmm')).toMatchObject({ current: 0, best: 7, shields: 0 })
  })

  it('holds two shields at most and refills after seven more', () => {
    expect(of('k'.repeat(30))).toMatchObject({ current: 30, shields: 2 })
    expect(of(`${'k'.repeat(14)}mm${'k'.repeat(6)}`)).toMatchObject({ current: 20, shields: 0 })
    expect(of(`${'k'.repeat(14)}mm${'k'.repeat(7)}`)).toMatchObject({ current: 21, shields: 1 })
    expect(of(`${'k'.repeat(10)}m${'k'.repeat(4)}`)).toMatchObject({ current: 14, shields: 0 })
  })

  it('today counts with the last tick and not before', () => {
    expect(of('kk', [item({ title: 'A', day: today, doneAt: noon - 1 })])).toMatchObject({ current: 3, today: 'kept', next: 7 })
    expect(of('kk', [item({ title: 'A', day: today, doneAt: noon - 1 }), item({ title: 'B', day: today })])).toMatchObject({ current: 2, today: 'open' })
  })

  it('yesterday can be caught up until noon', () => {
    const s = planState({ streak: run('2026-12-28', 'kk'), items: [item({ title: 'A', day: '2026-12-30' })] })
    expect(streakOf(s, noon - 1)).toMatchObject({ current: 2, pending: '2026-12-30' })
    expect(streakOf(s, noon)).toMatchObject({ pending: null })
    const caught = planState({ streak: run('2026-12-28', 'kk'), items: [item({ title: 'A', day: '2026-12-30', doneAt: noon - 5 })] })
    expect(streakOf(caught, noon - 1)).toMatchObject({ current: 3, pending: null })
  })

  it('knows from when to when each streak went, free and saved days included', () => {
    const day = (n: number) => addDays(today, -n)
    expect(of('kk..k').runs).toEqual([[day(5), day(1)]])
    expect(of('kkkmkk').runs).toEqual([[day(6), day(4)], [day(2), day(1)]])
    expect(of('kkkkkkkmk').runs).toEqual([[day(9), day(1)]])
    expect(of('kkkkkkkm').runs).toEqual([[day(8), day(1)]])
    expect(of('mm').runs).toEqual([])
    expect(of('kk', [item({ title: 'A', day: today, doneAt: noon - 1 })]).runs).toEqual([[day(2), today]])
  })

  it('links the days of one streak like a chain', () => {
    const streak = of('kkkmk.k')
    const links = daysFrom(addDays(today, -8), 9).map((d) => linkOf(streak, d)).map(({ before, after }) => `${before ? '-' : ' '}${after ? '-' : ' '}`)
    expect(links).toEqual(['  ', ' -', '--', '- ', '  ', ' -', '--', '- ', '  '])
  })

  it('has no end', () => {
    expect(of('k'.repeat(400))).toMatchObject({ current: 400, reached: 365, next: 730 })
  })

  it('marks every day', () => {
    const s = planState({
      streak: run('2026-12-20', 'kkkkkkkm.k'),
      items: [item({ title: 'A', day: '2026-12-30' }), item({ title: 'B', day: today }), item({ title: 'C', day: '2027-01-02' })],
    })
    const streak = streakOf(s, noon - 1)
    const mark = (day: string) => markOf(s, streak, day, noon - 1)
    expect([mark('2026-12-26'), mark('2026-12-27'), mark('2026-12-28'), mark('2026-12-30'), mark(today), mark('2027-01-01'), mark('2027-01-02')]).toEqual(['kept', 'saved', null, 'open', 'open', null, 'planned'])
    const lost = planState({ streak: run('2026-12-27', 'km') })
    expect(markOf(lost, streakOf(lost, noon), '2026-12-28', noon)).toBe('missed')
  })
})
