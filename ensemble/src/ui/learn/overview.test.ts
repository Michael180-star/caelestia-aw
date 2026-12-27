import { describe, expect, it } from 'vitest'
import type { LearnState } from '../../core/learn/progress'
import type { Review } from '../../core/learn/recall'
import type { Exercise, StudySet, StudySubject } from '../../core/learn/types'
import { feed, item, lesson, planState } from '../../core/plan/testkit'
import type { Task } from '../../core/types'
import { buildsOf, solid, subjectRows, timetable } from './overview'

const NOW = new Date(2026, 0, 12, 16).getTime()
const DAY = 86_400_000
const subject = (id: string, name: string): StudySubject => ({ id, name, createdAt: 1, updatedAt: 1 })
const card = (id: string): Exercise => ({ id, topic: 'A', kind: 'card', ask: id, answer: id })
const set = (id: string, of: string, n: number): StudySet => ({ id, subject: of, title: id, sources: [], sheet: '', tasks: Array.from({ length: n }, (_, i) => card(`t${i}`)), createdAt: NOW - DAY, updatedAt: 1 })
const rev = (patch: Partial<Review> = {}): Review => ({ s: 1, d: 5, last: NOW - 3 * DAY, reps: 2, lapses: 0, hits: 1, ...patch })
const by = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]))
const world = (over: Partial<LearnState>): LearnState => ({ ...planState(), subjects: {}, sets: {}, reviews: {}, ...over })

describe('the overview', () => {
  it('puts the subject with the next test first, then what is due', () => {
    const s = world({
      ...planState({ items: [item({ title: 'Test BC', kind: 'test', day: '2026-01-15' })] }),
      subjects: by([subject('f1', 'AC'), subject('f2', 'BC'), subject('f3', 'DE')]),
      sets: by([set('l1', 'f1', 2), set('l2', 'f2', 3), set('l3', 'f3', 2)]),
      reviews: { l3: { t0: rev(), t1: rev() } },
    })
    const rows = subjectRows(s, NOW)
    expect(rows.map((r) => r.subject.name)).toEqual(['BC', 'DE', 'AC'])
    expect(rows[0]).toMatchObject({ exam: { day: '2026-01-15' }, level: { fresh: 3 } })
    expect(rows[1].level.due).toBe(2)
  })

  it('takes subjects from the timetable that are not there yet', () => {
    const lessons = [lesson('2026-01-13', '08:00', '08:50', 'AC'), lesson('2026-01-13', '09:00', '09:50', 'BC'), lesson('2026-01-14', '08:00', '08:50', 'BC'), lesson('2026-01-14', '09:00', '09:50', 'Turnen'), lesson('2025-11-01', '09:00', '09:50', 'Alt')]
    const s = world({ ...planState({ feeds: [feed(lessons)] }), subjects: by([subject('f1', 'AC')]) })
    expect(timetable(s, NOW)).toEqual(['BC', 'Turnen'])
  })

  it('knows what Claude is building right now', () => {
    const task = (id: string, patch: Partial<Task>): Task => ({ id, title: id, goal: '', status: 'running', threadId: 'main', createdAt: 1, updatedAt: NOW, costUsd: 0, steps: [], ...patch })
    const tasks = by([task('a', { learn: 'AC' }), task('b', { learn: 'BC', status: 'done' }), task('c', {}), task('d', { learn: 'BC', status: 'failed', updatedAt: NOW - 2 * DAY }), task('e', { learn: 'BC', status: 'failed' }), task('f', { learn: 'AC', deletedAt: 1 })])
    expect(buildsOf(tasks, NOW).map((x) => x.id)).toEqual(['a', 'e'])
    expect(buildsOf(tasks, NOW, 'AC').map((x) => x.id)).toEqual(['a'])
  })

  it('says how well something sits', () => {
    expect(solid(undefined, NOW)).toBe('new')
    expect(solid(rev({ hits: 0, lapses: 2 }), NOW)).toBe('weak')
    expect(solid(rev({ s: 30, last: NOW, hits: 1 }), NOW)).toBe('coming')
    expect(solid(rev({ s: 60, last: NOW, hits: 3 }), NOW)).toBe('sits')
  })
})
