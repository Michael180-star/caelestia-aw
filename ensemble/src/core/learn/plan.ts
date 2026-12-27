import { sameSubject } from '../plan/subjects'
import { examsBetween, findIn, itemsOn, type Exam } from '../plan/view'
import { dayKey } from '../time'
import type { PlanItem } from '../types'
import { covers, isAbout, levelOf, setsOf, stepFor, subjectsOf, type LearnState } from './progress'
import type { Mode } from './round'
import type { StudySet, StudySubject } from './types'

export interface Lesson {
  subject: string
  sets: string[]
  mode: Mode
}

export interface Played {
  subject: string
  mode: Mode
  tasks: number
  left: number
  minutes: number
  block?: string
}

export const TRIAL_FROM = 5
const TRIAL_BLOCKS = 5
const ENOUGH = 5
const LEARN = /(?<!\p{L})(?:lernen|üben|wiederholen|vorbereiten|study|learn|revise|practi[cs]e)(?!\p{L})/iu

const words = (text: string) => ` ${text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `
const named = (title: string, { name, long }: StudySubject) => [name, long].some((x) => !!x && (words(title).includes(words(x)) || sameSubject(title, x)))
const isLearning = (i: PlanItem) => i.kind === 'study' || (i.kind === 'todo' && LEARN.test(i.title))

function examFor(s: LearnState, { exam, examDay }: PlanItem): Exam | undefined {
  return exam && examDay ? examsBetween(s, examDay, examDay).find((e) => e.ids.includes(exam)) : undefined
}

function subjectFor(s: LearnState, item: PlanItem): StudySubject | undefined {
  if (!isLearning(item)) return undefined
  const exam = examFor(s, item)
  return subjectsOf(s).find((x) => (exam ? isAbout(exam, x) : named(item.title, x)))
}

const setsFor = (s: LearnState, subject: StudySubject, exam: Exam): StudySet[] => setsOf(s, subject.id).filter((x) => x.tasks.length && covers(s, x, exam))

function isTrial(s: LearnState, item: PlanItem, exam: Exam): boolean {
  const blocks = Object.values(s.plan)
    .filter((i) => i.kind === 'study' && !i.deletedAt && i.day !== null && exam.ids.includes(i.exam ?? ''))
    .sort((a, b) => a.day!.localeCompare(b.day!) || a.id.localeCompare(b.id))
  return blocks.length >= TRIAL_BLOCKS && blocks.at(-2)?.id === item.id
}

export function lessonFor(s: LearnState, item: PlanItem, now: number): Lesson | null {
  const subject = subjectFor(s, item)
  if (!subject) return null
  const exam = examFor(s, item)
  const sets = exam ? setsFor(s, subject, exam).map((x) => x.id) : (stepFor(s, subject, now)?.sets ?? [])
  if (!sets.length) return null
  const trial = !!exam && isTrial(s, item, exam) && sets.reduce((n, id) => n + s.sets[id].tasks.length, 0) >= TRIAL_FROM
  return { subject: subject.id, sets, mode: trial ? 'test' : 'learn' }
}

export function missingFor(s: LearnState, item: PlanItem, now: number): { subject: string; topic?: string } | null {
  if (!isLearning(item) || lessonFor(s, item, now)) return null
  const [exam, subject] = [examFor(s, item), subjectFor(s, item)]
  if (exam) return { subject: subject?.name ?? exam.subject, ...(exam.note ? { topic: exam.note } : {}) }
  return subject ? { subject: subject.name } : null
}

export function readyForExam(s: LearnState, exam: Exam, now: number): { subject: string; ready: number } | null {
  const subject = subjectsOf(s).find((x) => isAbout(exam, x))
  const sets = subject ? setsFor(s, subject, exam) : []
  return subject && sets.length ? { subject: subject.id, ready: levelOf(s, sets, now, exam).ready } : null
}

export function afterRound(s: LearnState, { subject, mode, tasks, left, minutes, block }: Played, title: string, now: number): { tick: string } | { add: PlanItem } | null {
  if (mode === 'weak' && tasks < ENOUGH && left) return null
  const own = block ? findIn(s, block) : null
  if (own) return own.doneAt === null ? { tick: own.id } : null
  const today = dayKey(now)
  const id = `learn-${subject}-${today}`
  const planned = itemsOn(s, today).filter((i) => i.id !== id && subjectFor(s, i)?.id === subject)
  const open = planned.filter((i) => i.doneAt === null)
  if (open.length) return { tick: (open.find((i) => i.exam) ?? open[0]).id }
  if (planned.length) return null
  const old = s.plan[id]
  const same = old && !old.deletedAt ? old : null
  return {
    add: {
      id, title: same?.title ?? title, day: today, part: null, time: null, minutes: (same?.minutes ?? 0) + minutes, kind: 'study', fixed: false, by: 'auto',
      doneAt: same?.doneAt ?? now, createdAt: Date.parse(today), updatedAt: Math.max(now, (old?.updatedAt ?? 0) + 1),
    },
  }
}
