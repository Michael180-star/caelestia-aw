import { isWeak, scopeOf, solidity, subjectLevel, subjectsOf, type LearnState, type Level } from '../../core/learn/progress'
import type { Review } from '../../core/learn/recall'
import type { StudySet, StudySubject } from '../../core/learn/types'
import { addDays } from '../../core/plan/days'
import { sameSubject } from '../../core/plan/subjects'
import type { Exam, PlanState } from '../../core/plan/view'
import { dayKey } from '../../core/time'
import type { Task, TaskStatus } from '../../core/types'

export interface SubjectRow {
  subject: StudySubject
  sets: StudySet[]
  exam: Exam | null
  covered: boolean
  level: Level
}

const DAY = 86_400_000
const LESSONS = { back: 14, ahead: 21 }
const SITS = 0.75
const BUILDING: TaskStatus[] = ['queued', 'running', 'waiting', 'needs-you']

export function rowOf(s: LearnState, subject: StudySubject, now: number): SubjectRow {
  const scope = scopeOf(s, subject, now)
  return { subject, sets: scope.all, exam: scope.exam, covered: scope.asked.length > 0, level: subjectLevel(s, scope, now) }
}

export function subjectRows(s: LearnState, now: number): SubjectRow[] {
  const day = (r: SubjectRow) => (r.exam && r.level.total ? r.exam.day : '9')
  return subjectsOf(s)
    .map((subject) => rowOf(s, subject, now))
    .sort((a, b) => day(a).localeCompare(day(b)) || b.level.due - a.level.due || a.subject.name.localeCompare(b.subject.name))
}

export function timetable(s: PlanState & Pick<LearnState, 'subjects'>, now: number): string[] {
  const today = dayKey(now)
  const [from, to] = [addDays(today, -LESSONS.back), addDays(today, LESSONS.ahead)]
  const count = new Map<string, number>()
  for (const f of Object.values(s.feeds)) if (!f.off) for (const e of f.events) if (e.kind === 'lesson' && e.day >= from && e.day <= to) count.set(e.title, (count.get(e.title) ?? 0) + 1)
  const known = Object.values(s.subjects).filter((x) => !x.deletedAt)
  return [...count.keys()].filter((title) => title && !known.some((x) => x.name === title || sameSubject(x.name, title))).sort((a, b) => count.get(b)! - count.get(a)! || a.localeCompare(b))
}

export function buildsOf(tasks: Record<string, Task>, now: number, subject?: string): Task[] {
  return Object.values(tasks)
    .filter((x) => x.learn !== undefined && !x.deletedAt && (BUILDING.includes(x.status) || (x.status === 'failed' && x.updatedAt > now - DAY)) && (subject === undefined || x.learn === subject))
    .sort((a, b) => a.createdAt - b.createdAt)
}

export type Solid = 'new' | 'weak' | 'coming' | 'sits'

export function solid(review: Review | undefined, now: number): Solid {
  if (!review) return 'new'
  if (isWeak(review)) return 'weak'
  return solidity(review, now) >= SITS ? 'sits' : 'coming'
}
