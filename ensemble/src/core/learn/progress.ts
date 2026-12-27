import { addDays, dateOf, daysBetween } from '../plan/days'
import { sameSubject } from '../plan/subjects'
import { examsBetween, minutesOf, type Exam, type PlanState } from '../plan/view'
import type { State } from '../store'
import { dayKey } from '../time'
import { interval, recall, type Review } from './recall'
import type { StudySet, StudySubject } from './types'

export type LearnState = PlanState & Pick<State, 'subjects' | 'sets' | 'reviews'>
export type Reviews = State['reviews']

export interface Level {
  total: number
  seen: number
  fresh: number
  due: number
  weak: number
  ready: number
}

export interface Step {
  subject: string
  sets: string[]
  exam: Exam | null
  due: number
  fresh: number
}

const HITS = [0, 0.6, 0.8, 1]
const AHEAD = 120
const BEFORE = 200
const NEAR = 14
const SOON = 21
const SCHOOL_STARTS = 8 * 60

const live = (x: { deletedAt?: number }) => !x.deletedAt

export const subjectsOf = (s: LearnState): StudySubject[] => Object.values(s.subjects).filter(live).sort((a, b) => a.name.localeCompare(b.name))
export const setsOf = (s: LearnState, subject: string): StudySet[] => Object.values(s.sets).filter((x) => live(x) && x.subject === subject).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

export function dueDay(review: Review, examDay: string | null): string {
  const last = dayKey(review.last)
  const next = addDays(last, interval(review))
  const latest = examDay && addDays(examDay, -1)
  return latest && last < latest && next > latest ? latest : next
}

export const solidity = (review: Review | undefined, at: number): number => (review ? recall(review, at) * HITS[Math.min(review.hits, HITS.length - 1)] : 0)
export const isWeak = (review: Review): boolean => !review.hits || (review.lapses > 0 && review.hits < 2)

export function ready(sets: StudySet[], reviews: Reviews, at: number): number {
  const all = sets.flatMap((set) => set.tasks.map((t) => solidity(reviews[set.id]?.[t.id], at)))
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0
}

export const isAbout = (exam: Exam, subject: Pick<StudySubject, 'name' | 'long'>): boolean => [subject.name, subject.long].some((name) => !!name && (sameSubject(exam.subject, name) || sameSubject(exam.title, name)))

export function examOf(s: PlanState, subject: Pick<StudySubject, 'name' | 'long'>, now: number): Exam | null {
  const today = dayKey(now)
  return examsBetween(s, today, addDays(today, AHEAD)).find((e) => isAbout(e, subject)) ?? null
}

export function covers(s: LearnState, set: StudySet, exam: Exam): boolean {
  if (set.exam?.day === exam.day) return set.exam.on
  const previous = examsBetween(s, addDays(exam.day, -BEFORE), addDays(exam.day, -1)).findLast((e) => sameSubject(e.subject, exam.subject))
  return !previous || dayKey(set.createdAt) > previous.day
}

export function uncovered(s: LearnState, now: number): Exam[] {
  const today = dayKey(now)
  const subjects = subjectsOf(s)
  return examsBetween(s, today, addDays(today, SOON)).filter((exam) => !subjects.some((subject) => isAbout(exam, subject) && setsOf(s, subject.id).some((set) => set.tasks.length && covers(s, set, exam))))
}

export const examTime = (exam: Exam): number => dateOf(exam.day).getTime() + (exam.from ? minutesOf(exam.from) : SCHOOL_STARTS) * 60_000

export function levelOf(s: LearnState, sets: StudySet[], now: number, exam: Exam | null): Level {
  const today = dayKey(now)
  const reviews = sets.flatMap((set) => set.tasks.map((t) => s.reviews[set.id]?.[t.id]))
  const seen = reviews.filter((r) => r !== undefined)
  return {
    total: reviews.length,
    seen: seen.length,
    fresh: reviews.length - seen.length,
    due: seen.filter((r) => dueDay(r, exam?.day ?? null) <= today).length,
    weak: seen.filter(isWeak).length,
    ready: ready(sets, s.reviews, exam ? Math.max(now, examTime(exam)) : now),
  }
}

export function goalOf(s: LearnState, sets: StudySet[], now: number): Exam | null {
  const subject = s.subjects[sets[0]?.subject]
  const exam = subject ? examOf(s, subject, now) : null
  return exam && sets.every((x) => covers(s, x, exam)) ? exam : null
}

export interface Scope {
  exam: Exam | null
  asked: StudySet[]
  all: StudySet[]
}

export function scopeOf(s: LearnState, subject: StudySubject, now: number): Scope {
  const all = setsOf(s, subject.id).filter((x) => x.tasks.length)
  const exam = examOf(s, subject, now)
  return { exam, asked: exam ? all.filter((x) => covers(s, x, exam)) : [], all }
}

export function subjectLevel(s: LearnState, { exam, asked, all }: Scope, now: number): Level {
  return asked.length ? levelOf(s, asked, now, exam) : levelOf(s, all, now, null)
}

export function stepFor(s: LearnState, subject: StudySubject, now: number): Step | null {
  const { exam, asked, all } = scopeOf(s, subject, now)
  if (!all.length) return null
  const step = (sets: StudySet[], goal: Exam | null): Step => {
    const { due, fresh } = levelOf(s, sets, now, goal)
    return { subject: subject.id, sets: sets.map((x) => x.id), exam: goal, due, fresh }
  }
  if (asked.length) {
    const first = step(asked, exam)
    if (first.due || first.fresh || asked.length === all.length) return first
  }
  return step(all, null)
}

export function nextStep(s: LearnState, now: number): Step | null {
  const today = dayKey(now)
  const steps = subjectsOf(s).flatMap((subject) => stepFor(s, subject, now) ?? []).filter((x) => x.due || x.fresh)
  const urgent = steps.filter((x) => x.exam && daysBetween(today, x.exam.day) <= NEAR).sort((a, b) => a.exam!.day.localeCompare(b.exam!.day))
  const touched = (x: Step) => Math.max(...x.sets.map((id) => s.sets[id].updatedAt))
  return urgent[0] ?? steps.sort((a, b) => b.due - a.due || touched(b) - touched(a))[0] ?? null
}
