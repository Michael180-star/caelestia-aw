import { describe, expect, it } from 'vitest'
import { item, series } from '../plan/testkit'
import { examsBetween } from '../plan/view'
import { studyChanges } from '../plan/study'
import { initialState, type State } from '../store'
import type { PlanItem } from '../types'
import { afterRound, lessonFor, missingFor, readyForExam } from './plan'
import type { Card, StudySet, StudySubject } from './types'

const DAY = 86_400_000
const NOW = new Date(2027, 0, 12, 16).getTime()
const TODAY = '2027-01-12'
const byId = <T extends { id: string }>(...list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]))
const card = (id: string): Card => ({ id, topic: 'A', kind: 'card', ask: `Frage ${id}`, answer: `Antwort ${id}` })
const set = (id: string, subject: string, patch: Partial<StudySet> = {}): StudySet => ({ id, subject, title: id, sources: [], sheet: '', tasks: [card(`${id}a`)], createdAt: NOW - DAY, updatedAt: NOW, ...patch })
const subject = (id: string, name: string, long?: string): StudySubject => ({ id, name, ...(long ? { long } : {}), createdAt: 1, updatedAt: 1 })
const state = (items: PlanItem[], patch: Partial<State> = {}): State => ({
  ...initialState(),
  subjects: byId(subject('ac', 'AC', 'Anorganische Chemie'), subject('m', 'Mathe'), subject('bio', 'Bio')),
  sets: byId(set('alt', 'ac', { createdAt: NOW - 90 * DAY }), set('puffer', 'ac'), set('ableiten', 'm')),
  plan: byId(...items),
  ...patch,
})

const before = item({ id: 'x0', title: 'AC-Test', kind: 'test', day: '2026-12-10' })
const exam = item({ id: 'x1', title: 'AC-Test', kind: 'test', day: '2027-01-20' })
const planned = (tests: PlanItem[]) => {
  const s = state(tests)
  const blocks = studyChanges(s, NOW, true, (stage, name) => `${stage} ${name}`)
  return { s: { ...s, plan: { ...s.plan, ...byId(...blocks) } }, blocks: blocks.sort((a, b) => a.day!.localeCompare(b.day!)) }
}

describe('a study block in the plan', () => {
  it('knows what to learn: what the test is about', () => {
    const { s, blocks } = planned([before, exam])
    expect(blocks).toHaveLength(3)
    expect(blocks.map((b) => lessonFor(s, b, NOW))).toEqual([
      { subject: 'ac', sets: ['puffer'], mode: 'learn' },
      { subject: 'ac', sets: ['puffer'], mode: 'learn' },
      { subject: 'ac', sets: ['puffer'], mode: 'learn' },
    ])
  })

  it('has a trial before a big one', () => {
    const { s, blocks } = planned([before, { ...exam, title: 'AC Schularbeit' }])
    const modes = (n: number) => blocks.map((b) => lessonFor({ ...s, sets: byId(set('puffer', 'ac', { tasks: Array.from({ length: n }, (_, i) => card(`k${i}`)) })) }, b, NOW)?.mode)
    expect(modes(5)).toEqual(['learn', 'learn', 'learn', 'test', 'learn'])
    expect(modes(4)).toEqual(['learn', 'learn', 'learn', 'learn', 'learn'])
  })

  it('has nothing to offer without a set for that test', () => {
    const { s, blocks } = planned([{ ...exam, title: 'Bio-Test' }])
    expect(lessonFor(s, blocks[0], NOW)).toBeNull()
    expect(lessonFor({ ...s, sets: {} }, blocks[0], NOW)).toBeNull()
  })

  it('may be written by hand', () => {
    const s = state([])
    const lesson = (title: string, over: Partial<PlanItem> = {}) => lessonFor(s, item({ title, day: TODAY, ...over }), NOW)
    expect(lesson('AC lernen')).toEqual({ subject: 'ac', sets: ['alt', 'puffer'], mode: 'learn' })
    expect(lesson('Für Mathematik üben')?.subject).toBe('m')
    expect(lesson('anorganische Chemie wiederholen')?.subject).toBe('ac')
    expect(lesson('Mathe', { kind: 'study' })?.subject).toBe('m')
    expect(lesson('AC-Heft kaufen')).toBeNull()
    expect(lesson('Vacuum lernen')).toBeNull()
    expect(lesson('Gitarre üben')).toBeNull()
  })

  it('says what is missing instead', () => {
    const { s, blocks } = planned([{ ...exam, title: 'Bio-Test', note: 'Zelle und Zellatmung' }])
    expect(missingFor(s, blocks[0], NOW)).toEqual({ subject: 'Bio', topic: 'Zelle und Zellatmung' })
    expect(missingFor(s, item({ title: 'Bio lernen', day: TODAY }), NOW)).toEqual({ subject: 'Bio' })
    expect(missingFor(s, item({ title: 'AC lernen', day: TODAY }), NOW)).toBeNull()
    expect(missingFor(s, item({ title: 'Gitarre üben', day: TODAY }), NOW)).toBeNull()
    expect(missingFor({ ...s, subjects: {}, sets: {} }, blocks[0], NOW)).toEqual({ subject: 'Bio', topic: 'Zelle und Zellatmung' })
  })
})

describe('a test in the plan', () => {
  it('shows how ready one is for that day', () => {
    const s = state([before, exam, item({ id: 'x2', title: 'Bio-Test', kind: 'test', day: '2027-01-21' }), item({ id: 'x3', title: 'Referat', kind: 'test', day: '2027-01-22' })])
    const of = (day: string) => readyForExam(s, examsBetween(s, day, day)[0], NOW)
    expect(of('2027-01-20')).toEqual({ subject: 'ac', ready: 0 })
    expect(of('2027-01-21')).toBeNull()
    expect(of('2027-01-22')).toBeNull()
    const learned = { ...s, reviews: { puffer: { puffera: { s: 60, d: 5, last: NOW, reps: 3, lapses: 0, hits: 3 } } } }
    expect(readyForExam(learned, examsBetween(s, '2027-01-20', '2027-01-20')[0], NOW)!.ready).toBeGreaterThan(0.9)
  })
})

describe('after a round', () => {
  const round = { subject: 'ac', mode: 'learn' as const, tasks: 10, left: 4, minutes: 6 }
  const title = 'AC lernen'

  it('ticks the block it was started from', () => {
    const other = item({ id: 'p9', title: 'AC üben', day: TODAY })
    const block = item({ id: 'p1', title: 'AC lernen', day: '2027-01-14' })
    expect(afterRound(state([other, block]), { ...round, block: 'p1' }, title, NOW)).toEqual({ tick: 'p1' })
  })

  it('else ticks the one of today, the one for the test first', () => {
    const { s, blocks } = planned([before, exam])
    const mine = item({ id: 'p1', title: 'AC lernen', day: TODAY })
    const auto = { ...blocks[0], day: TODAY }
    const both = { ...s, plan: { ...s.plan, [mine.id]: mine, [auto.id]: auto } }
    expect(afterRound(both, round, title, NOW)).toEqual({ tick: auto.id })
    expect(afterRound(both, { ...round, subject: 'm' }, 'Mathe lernen', NOW)).toMatchObject({ add: { title: 'Mathe lernen' } })
    expect(afterRound({ ...both, plan: byId(mine) }, round, title, NOW)).toEqual({ tick: 'p1' })
  })

  it('also ticks what comes back every week', () => {
    const weekly = series({ id: 's1', title: 'AC lernen', days: [2] })
    expect(afterRound(state([], { series: byId(weekly) }), round, title, NOW)).toEqual({ tick: `s1@${TODAY}` })
  })

  it('writes down what was not planned, once a day', () => {
    const first = afterRound(state([]), round, title, NOW)
    const done = { id: `learn-ac-${TODAY}`, title, day: TODAY, kind: 'study', by: 'auto', minutes: 6, doneAt: NOW, createdAt: Date.parse(TODAY) }
    expect(first).toEqual({ add: expect.objectContaining(done) })
    const add = (first as { add: PlanItem }).add
    const later = NOW + 3_600_000
    expect(afterRound(state([add]), { ...round, minutes: 9 }, title, later)).toEqual({ add: expect.objectContaining({ ...done, minutes: 15, doneAt: NOW, updatedAt: later }) })
    const gone = { ...add, deletedAt: later }
    expect(afterRound(state([gone]), { ...round, minutes: 9 }, title, later)).toEqual({ add: expect.objectContaining({ ...done, minutes: 9, doneAt: later }) })
  })

  it('leaves ticked blocks alone and adds nothing beside them', () => {
    const done = item({ id: 'p1', title: 'AC lernen', day: TODAY, doneAt: NOW - 1000 })
    expect(afterRound(state([done]), round, title, NOW)).toBeNull()
    expect(afterRound(state([done]), { ...round, block: 'p1' }, title, NOW)).toBeNull()
  })

  it('does not count a tiny weak round while a lot is left', () => {
    const block = item({ id: 'p1', title: 'AC lernen', day: TODAY })
    const weak = { ...round, mode: 'weak' as const, tasks: 2 }
    expect(afterRound(state([block]), weak, title, NOW)).toBeNull()
    expect(afterRound(state([block]), { ...weak, left: 0 }, title, NOW)).toEqual({ tick: 'p1' })
    expect(afterRound(state([block]), { ...weak, tasks: 5 }, title, NOW)).toEqual({ tick: 'p1' })
  })
})
