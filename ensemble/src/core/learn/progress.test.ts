import { describe, expect, it } from 'vitest'
import { initialState, type State } from '../store'
import type { PlanItem } from '../types'
import { covers, dueDay, examOf, isWeak, levelOf, nextStep, ready, setsOf, uncovered } from './progress'
import type { Review } from './recall'
import type { Card, StudySet, StudySubject } from './types'

const DAY = 86_400_000
const NOW = new Date(2026, 0, 12, 16).getTime()
const rev = (patch: Partial<Review> = {}): Review => ({ s: 10, d: 5, last: NOW - 2 * DAY, reps: 3, lapses: 0, hits: 3, ...patch })
const card = (id: string, topic = 'A'): Card => ({ id, topic, kind: 'card', ask: `Frage ${id}`, answer: `Antwort ${id}` })
const set = (id: string, subject: string, ids: string[], patch: Partial<StudySet> = {}): StudySet => ({ id, subject, title: id, sources: [], sheet: '', tasks: ids.map((x) => card(x)), createdAt: NOW - 5 * DAY, updatedAt: NOW, ...patch })
const subject = (id: string, name: string, patch: Partial<StudySubject> = {}): StudySubject => ({ id, name, createdAt: 1, updatedAt: 1, ...patch })
const test = (id: string, day: string, title: string): PlanItem => ({ id, day, title, kind: 'test', by: 'me', doneAt: null, createdAt: 1, updatedAt: 1 }) as PlanItem
const state = (patch: Partial<State>): State => ({ ...initialState(), ...patch })
const byId = <T extends { id: string }>(...list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]))

describe('due days', () => {
  it('follow the interval in calendar days', () => {
    expect(dueDay(rev({ s: 2.3, last: new Date(2026, 0, 10, 23).getTime() }), null)).toBe('2026-01-12')
    expect(dueDay(rev({ s: 0.2, last: NOW }), null)).toBe('2026-01-13')
  })

  it('come before the exam at the latest', () => {
    const last = new Date(2026, 0, 12, 9).getTime()
    expect(dueDay(rev({ s: 30, last }), '2026-01-20')).toBe('2026-01-19')
    expect(dueDay(rev({ s: 3, last }), '2026-01-20')).toBe('2026-01-15')
    expect(dueDay(rev({ s: 30, last }), '2026-01-13')).toBe('2026-02-11')
  })
})

describe('readiness', () => {
  it('is zero without answers and grows with days of success', () => {
    const s = set('l1', 'f1', ['a', 'b'])
    expect(ready([s], {}, NOW)).toBe(0)
    expect(ready([s], { l1: { a: rev({ hits: 1, last: NOW }) } }, NOW)).toBeCloseTo(0.3, 9)
    expect(ready([s], { l1: { a: rev({ hits: 2, last: NOW }), b: rev({ hits: 5, last: NOW }) } }, NOW)).toBeCloseTo(0.9, 9)
    expect(ready([s], { l1: { a: rev({ hits: 0, last: NOW }), b: rev({ last: NOW }) } }, NOW)).toBeCloseTo(0.5, 9)
  })

  it('looks ahead to the exam', () => {
    const s = set('l1', 'f1', ['a'])
    const reviews = { l1: { a: rev({ s: 10, last: NOW }) } }
    expect(ready([s], reviews, NOW + 10 * DAY)).toBeCloseTo(0.9, 3)
  })

  it('never gives NaN', () => {
    expect(ready([], {}, NOW)).toBe(0)
    expect(ready([set('l1', 'f1', [])], {}, NOW)).toBe(0)
  })
})

describe('exams of a subject', () => {
  const s = state({
    subjects: byId(subject('f1', 'AC', { long: 'Anorganische Chemie' }), subject('f2', 'Bio')),
    sets: byId(set('l1', 'f1', ['a'], { createdAt: NOW - 40 * DAY }), set('l2', 'f1', ['b'], { createdAt: NOW - 3 * DAY }), set('l3', 'f2', ['c'])),
    plan: byId(test('p1', '2025-12-15', 'AC Test'), test('p2', '2026-01-20', 'AC-Test'), test('p3', '2026-02-20', 'AC Schularbeit'), test('p4', '2026-01-15', 'Mathe Test')),
  })

  it('finds the next one, also by the long name', () => {
    expect(examOf(s, s.subjects.f1, NOW)?.day).toBe('2026-01-20')
    expect(examOf(s, s.subjects.f2, NOW)).toBeNull()
    const long = state({ ...s, plan: byId(test('p1', '2026-01-30', 'Test Anorganische Chemie')) })
    expect(examOf(long, s.subjects.f1, NOW)?.day).toBe('2026-01-30')
  })

  it('takes what came after the previous exam, unless told otherwise', () => {
    const exam = examOf(s, s.subjects.f1, NOW)!
    expect(covers(s, s.sets.l1, exam)).toBe(false)
    expect(covers(s, s.sets.l2, exam)).toBe(true)
    expect(covers(s, { ...s.sets.l1, exam: { day: '2026-01-20', on: true } }, exam)).toBe(true)
    expect(covers(s, { ...s.sets.l2, exam: { day: '2026-01-20', on: false } }, exam)).toBe(false)
    expect(covers(s, { ...s.sets.l1, exam: { day: '2025-12-15', on: true } }, exam)).toBe(false)
  })

  it('names exams without anything to learn from', () => {
    expect(uncovered(s, NOW).map((e) => e.title)).toEqual(['Mathe Test'])
    expect(uncovered({ ...s, sets: {} }, NOW).map((e) => e.title)).toEqual(['Mathe Test', 'AC-Test'])
  })
})

describe('levels', () => {
  it('counts what is new, due and shaky', () => {
    const s = state({
      subjects: byId(subject('f1', 'AC')),
      sets: byId(set('l1', 'f1', ['a', 'b', 'c', 'd'])),
      reviews: { l1: { a: rev(), b: rev({ s: 1 }), c: rev({ hits: 0, lapses: 1, last: NOW }), gone: rev() } },
    })
    expect(levelOf(s, [s.sets.l1], NOW, null)).toMatchObject({ total: 4, seen: 3, fresh: 1, due: 1, weak: 1 })
    expect(isWeak(rev({ hits: 0 }))).toBe(true)
    expect(isWeak(rev({ hits: 1, lapses: 1 }))).toBe(true)
    expect(isWeak(rev({ hits: 1 }))).toBe(false)
    expect(isWeak(rev({ hits: 2, lapses: 3 }))).toBe(false)
  })

  it('leaves deleted sets out', () => {
    const s = state({ sets: byId(set('l1', 'f1', ['a']), set('l2', 'f1', ['a'], { deletedAt: 1 }), set('l3', 'f2', ['a'])) })
    expect(setsOf(s, 'f1').map((x) => x.id)).toEqual(['l1'])
  })
})

describe('the next step', () => {
  const subjects = byId(subject('f1', 'AC'), subject('f2', 'Bio'), subject('f3', 'Englisch'))
  const sets = byId(set('l1', 'f1', ['a', 'b']), set('l2', 'f2', ['a', 'b', 'c']))

  it('goes for the nearest exam first', () => {
    const s = state({ subjects, sets, plan: byId(test('p1', '2026-01-20', 'AC-Test'), test('p2', '2026-01-16', 'Bio Test')) })
    expect(nextStep(s, NOW)).toMatchObject({ subject: 'f2', sets: ['l2'], exam: { day: '2026-01-16' } })
  })

  it('else for what is due, else for what is new', () => {
    const s = state({ subjects, sets, reviews: { l1: { a: rev({ s: 1 }), b: rev({ s: 1 }) } } })
    expect(nextStep(s, NOW)).toMatchObject({ subject: 'f1', sets: ['l1'], exam: null, due: 2 })
    expect(nextStep(state({ subjects, sets }), NOW)).toMatchObject({ due: 0 })
  })

  it('passes over an exam where everything sits for today', () => {
    const s = state({ subjects, sets, plan: byId(test('p1', '2026-01-20', 'AC-Test')), reviews: { l1: { a: rev({ last: NOW, s: 3 }), b: rev({ last: NOW, s: 3 }) } } })
    expect(nextStep(s, NOW)).toMatchObject({ subject: 'f2' })
  })

  it('is nothing when nothing is there', () => {
    expect(nextStep(state({ subjects }), NOW)).toBeNull()
  })
})
