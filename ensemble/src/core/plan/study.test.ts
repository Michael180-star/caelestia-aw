import { describe, expect, it } from 'vitest'
import type { FeedEvent, PlanItem } from '../types'
import { resultOf } from './streak'
import { studyChanges } from './study'
import { feed, item, lesson, planState } from './testkit'
import type { PlanState } from './view'

const at = (text: string) => new Date(text).getTime()
const NOW = at('2026-12-28T10:00')
const FRI = '2027-01-01'
const exam = (day: string, title: string, over: Partial<FeedEvent> = {}) => lesson(day, '09:45', '10:35', title, { id: `untis:exam-${title}`, kind: 'exam', ...over })
const school = (...events: FeedEvent[]) => planState({ feeds: [feed(events)] })
const changes = (s: PlanState, now = NOW, on = true) => studyChanges(s, now, on, (stage, subject) => `${subject}: ${stage}`)
const apply = (s: PlanState, items: PlanItem[]): PlanState => ({ ...s, plan: { ...s.plan, ...Object.fromEntries(items.map((i) => [i.id, i])) } })
const planned = (s: PlanState, now = NOW) => apply(s, changes(s, now))
const blocks = (s: PlanState) => Object.values(s.plan).filter((i) => i.kind === 'study' && !i.deletedAt).sort((a, b) => a.day!.localeCompare(b.day!))
const days = (s: PlanState) => blocks(s).map((i) => i.day!.slice(5))

describe('study blocks', () => {
  it('a test gets three on the days before it', () => {
    const s = planned(school(exam(FRI, 'Englisch')))
    expect(blocks(s).map((i) => [i.id, i.day, i.title])).toEqual([
      ['study-untis:exam-Englisch-1', '2026-12-29', 'Englisch: overview'],
      ['study-untis:exam-Englisch-2', '2026-12-30', 'Englisch: practice'],
      ['study-untis:exam-Englisch-3', '2026-12-31', 'Englisch: review'],
    ])
    expect(blocks(s)[0]).toMatchObject({ kind: 'study', part: 'afternoon', time: null, minutes: 45, fixed: false, by: 'auto', exam: 'untis:exam-Englisch', examDay: FRI, doneAt: null, createdAt: Date.parse(FRI), updatedAt: 1 })
  })

  it('a big one gets five in the week before', () => {
    const s = planned(school(exam('2027-01-08', 'Mathematik', { note: 'Schularbeit' })))
    expect(blocks(s).map((i) => [i.day!.slice(5), i.title.split(' ')[1]])).toEqual([['01-03', 'overview'], ['01-04', 'practice'], ['01-05', 'practice'], ['01-06', 'trial'], ['01-07', 'review']])
  })

  it('spares busy days, but never the day before the test', () => {
    const busy = (day: string) => item({ title: 'Projekt', day, minutes: 120 })
    expect(days(planned({ ...school(exam(FRI, 'Englisch')), plan: planState({ items: [busy('2026-12-30'), busy('2026-12-31')] }).plan }))).toEqual(['12-28', '12-29', '12-31'])
    expect(days(planned(school(exam(FRI, 'Englisch'), lesson('2026-12-29', '08:00', '17:20', 'Werkstatt'))))).toEqual(['12-28', '12-30', '12-31'])
  })

  it('two tests share the days between them', () => {
    expect(days(planned(school(exam(FRI, 'Englisch'), exam(FRI, 'Latein'))))).toEqual(['12-28', '12-29', '12-30', '12-30', '12-31', '12-31'])
    expect(days(planned(school(exam(FRI, 'Englisch'), exam('2027-01-02', 'Latein'))))).toEqual(['12-29', '12-30', '12-30', '12-31', '12-31', '01-01'])
  })

  it('comes in the evening when school ends late', () => {
    expect(blocks(planned(school(exam('2026-12-29', 'Englisch'), lesson('2026-12-28', '08:00', '17:20', 'Werkstatt'))))).toMatchObject([{ day: '2026-12-28', part: 'evening' }])
  })

  it('a test tomorrow gets one block today, in the evening none', () => {
    const s = school(exam('2026-12-29', 'Englisch'))
    expect(blocks(planned(s))).toMatchObject([{ day: '2026-12-28', title: 'Englisch: review' }])
    expect(changes(s, at('2026-12-28T18:30'))).toEqual([])
    expect(days(planned(school(exam(FRI, 'Englisch')), at('2026-12-28T18:30')))).toEqual(['12-29', '12-30', '12-31'])
  })

  it('a test far away waits', () => {
    expect(changes(school(exam('2027-01-12', 'Englisch')))).toEqual([])
    expect(changes(school(exam('2027-01-11', 'Englisch')))).toHaveLength(3)
  })

  it('running again changes nothing, a deleted block stays away', () => {
    const s = planned(school(exam(FRI, 'Englisch')))
    expect(changes(s)).toEqual([])
    const without = apply(s, blocks(s).map((i) => ({ ...i, deletedAt: NOW })))
    expect(changes(without)).toEqual([])
  })

  it('own tests count, and one known twice counts once', () => {
    const own = item({ id: 'own', title: 'Englisch-Test', day: FRI, kind: 'test' })
    const s = planned(planState({ items: [own] }))
    expect(blocks(s).map((i) => i.exam)).toEqual(['own', 'own', 'own'])
    expect(changes({ ...s, feeds: { untis: feed([exam(FRI, 'E')]) } })).toEqual([])
  })

  it('a test planned on two devices at once ends up with one set', () => {
    const own = item({ id: 'own', title: 'Englisch-Test', day: FRI, kind: 'test' })
    const both = { ...planned(school(exam(FRI, 'Englisch'))) }
    const merged = apply({ ...both, plan: { ...both.plan, own } }, Object.values(planned(planState({ items: [own] })).plan))
    expect(blocks(merged)).toHaveLength(6)
    const next = apply(merged, changes(merged))
    expect(blocks(next).map((i) => i.exam)).toEqual(['own', 'own', 'own'])
    expect(changes(next)).toEqual([])
  })
})

describe('when a test changes', () => {
  const start = planned(school(exam('2027-01-08', 'Mathematik', { note: 'Schularbeit' })))
  const [first, second, third, ...rest] = blocks(start)
  const moved = (day: string) => ({ untis: feed([exam(day, 'Mathematik', { note: 'Schularbeit' })]) })

  it('open blocks follow it, done ones and ones moved by hand stay', () => {
    const s = apply(start, [{ ...first, doneAt: NOW }, { ...second, day: '2026-12-29', by: 'me' }])
    const now = at('2027-01-03T10:00')
    const next = apply({ ...s, feeds: moved('2027-01-11') }, changes({ ...s, feeds: moved('2027-01-11') }, now))
    expect(blocks(next).map((i) => [i.id.slice(-1), i.day!.slice(5), i.examDay])).toEqual([['2', '12-29', '2027-01-11'], ['1', '01-03', '2027-01-08'], ['3', '01-08', '2027-01-11'], ['4', '01-09', '2027-01-11'], ['5', '01-10', '2027-01-11']])
    expect(next.plan[third.id].updatedAt).toBe(now)
    expect(changes(next, now)).toEqual([])
  })

  it('a block moved by hand only follows when it would come after the test', () => {
    const s = apply(start, [{ ...rest[1], day: '2027-01-07', by: 'claude' }])
    const next = apply({ ...s, feeds: moved('2027-01-05') }, changes({ ...s, feeds: moved('2027-01-05') }))
    expect(blocks(next).every((i) => i.day! < '2027-01-05' && i.examDay === '2027-01-05')).toBe(true)
    expect(new Set(days(next)).size).toBe(5)
  })

  it('when too few days are left, the last steps win', () => {
    const next = apply({ ...start, feeds: moved('2026-12-30') }, changes({ ...start, feeds: moved('2026-12-30') }))
    expect(blocks(next).map((i) => [i.day!.slice(5), i.title.split(' ')[1]])).toEqual([['12-28', 'trial'], ['12-29', 'review']])
  })

  it('a cancelled test and one that is gone take their open blocks along', () => {
    const left = (feeds: PlanState['feeds']) => blocks(apply({ ...start, feeds }, changes({ ...start, feeds }))).length
    expect(left({ untis: feed([exam('2027-01-08', 'Mathematik', { state: 'cancelled' })]) })).toBe(0)
    expect(left({ untis: feed([]) })).toBe(0)
    expect(left({ untis: feed([], { off: true }) })).toBe(5)
    expect(left({})).toBe(5)
  })

  it('a deleted own test takes its blocks along', () => {
    const own = item({ id: 'own', title: 'Englisch-Test', day: FRI, kind: 'test' })
    const s = planned(planState({ items: [own] }))
    expect(blocks(apply(s, changes(apply(s, [{ ...own, deletedAt: NOW }]))))).toEqual([])
  })

  it('after the test open blocks go, their days stay missed', () => {
    const s = planned(school(exam(FRI, 'Englisch')))
    expect(changes(s, at('2027-01-01T09:00'))).toEqual([])
    const after = at('2027-01-02T00:10')
    const next = apply(s, changes(s, after))
    expect(blocks(next)).toEqual([])
    expect(resultOf(next, '2026-12-31', after)).toBe('missed')
    const own = apply(planState({ items: [item({ id: 'own', title: 'Test Latein', day: FRI, kind: 'test' })] }), [{ ...blocks(s)[2], id: 'x', exam: 'own', day: FRI }])
    expect(changes(own, at('2027-01-02T09:00'))).toEqual([])
    expect(changes(own, at('2027-01-02T12:00'))).toMatchObject([{ id: 'x', deletedAt: at('2027-01-02T12:00') }])
  })

  it('switched off, open blocks go and none come', () => {
    expect(blocks(apply(start, changes(start, NOW, false)))).toEqual([])
    expect(changes(school(exam(FRI, 'Englisch')), NOW, false)).toEqual([])
  })
})
