import { dayKey } from '../time'
import type { DayPart, PlanItem } from '../types'
import { addDays, daysBetween, daysFrom, graceEnd } from './days'
import { eventsOn, examsBetween, itemsOn, minutesOf, schoolOn, type Exam, type PlanState } from './view'

export type Stage = 'overview' | 'practice' | 'trial' | 'review'
export type StudyTitle = (stage: Stage, subject: string) => string

const STAGES: Stage[][] = [[], ['review'], ['practice', 'review'], ['overview', 'practice', 'review'], ['overview', 'practice', 'practice', 'review'], ['overview', 'practice', 'practice', 'trial', 'review']]
const SMALL = { blocks: 3, days: 4 }
const BIG = { blocks: 5, days: 7 }
const MINUTES = 45
const USUAL_MINUTES = 30
const EXAM_LOAD = 60
const AHEAD = 14
const HORIZON = 70
const TOO_LATE_HOUR = 18
const SCHOOL_OUT = 13 * 60
const LONG_SCHOOL = '16:30'

const size = (exam: Exam) => (exam.big ? BIG : SMALL)
const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0)
const partOn = (s: PlanState, day: string): DayPart => ((schoolOn(s, day)?.to ?? '') > LONG_SCHOOL ? 'evening' : 'afternoon')

function load(s: PlanState, day: string, own: Set<string>): number {
  const tasks = sum(itemsOn(s, day).filter((i) => i.kind !== 'test' && !own.has(i.id)), (i) => i.minutes ?? USUAL_MINUTES)
  const events = sum(eventsOn(s, day).filter((e) => e.from && e.to > e.from), (e) => minutesOf(e.to) - minutesOf(e.from))
  const school = schoolOn(s, day)
  return tasks + events + (school?.to ? Math.max(0, minutesOf(school.to) - SCHOOL_OUT) : 0) + EXAM_LOAD * examsBetween(s, day, day).length
}

function pick(s: PlanState, exam: Exam, count: number, now: number, own: Set<string>): string[] {
  const today = dayKey(now)
  const first = new Date(now).getHours() >= TOO_LATE_HOUR ? addDays(today, 1) : today
  const window = addDays(exam.day, -size(exam).days)
  const from = window > first ? window : first
  const days = daysFrom(from, Math.max(0, daysBetween(from, exam.day)))
  const last = days.pop()
  if (!last || !count) return []
  const calm = days.map((day) => ({ day, load: load(s, day, own) })).sort((a, b) => a.load - b.load || b.day.localeCompare(a.day))
  return [...calm.slice(0, count - 1).map((d) => d.day), last].sort()
}

function gone(s: PlanState, id: string): boolean {
  const feed = s.feeds[id.split(':')[0]]
  return id in s.plan || (!!feed && !feed.off)
}

export function studyChanges(s: PlanState, now: number, on: boolean, title: StudyTitle): PlanItem[] {
  const today = dayKey(now)
  const changed = new Map<string, PlanItem>()
  let state = s
  const put = (item: PlanItem) => {
    changed.set(item.id, item)
    state = { ...state, plan: { ...state.plan, [item.id]: item } }
  }
  const drop = (item: PlanItem) => put({ ...item, deletedAt: now, updatedAt: now })

  const study = Object.values(s.plan).filter((i) => i.kind === 'study' && i.exam)
  const open = study.filter((i) => !i.deletedAt && i.doneAt === null)
  if (!on) {
    for (const i of open) if (i.by === 'auto' && i.day !== null && i.day >= today) drop(i)
    return [...changed.values()]
  }

  const exams = examsBetween(s, today, addDays(today, HORIZON))
  const moved = new Map<Exam, PlanItem[]>()
  for (const i of open) {
    const exam = exams.find((e) => e.ids.includes(i.exam!))
    if (!exam) {
      const over = i.examDay! < today
      if (over ? i.day === null || now >= graceEnd(i.day) : gone(s, i.exam!)) drop(i)
      continue
    }
    const sets = [...new Set(study.flatMap((x) => (exam.ids.includes(x.exam!) ? [x.exam!] : [])))].sort()
    if (i.exam !== sets[0] && i.by === 'auto') drop(i)
    else if (exam.day !== i.examDay) moved.set(exam, [...(moved.get(exam) ?? []), i])
  }

  for (const [exam, items] of moved) {
    const follow = items.filter((i) => i.by === 'auto' || (i.day !== null && i.day >= exam.day)).sort((a, b) => a.id.localeCompare(b.id))
    for (const i of items) if (!follow.includes(i)) put({ ...i, examDay: exam.day, updatedAt: now })
    const days = pick(state, exam, follow.length, now, new Set(items.map((i) => i.id)))
    follow.forEach((i, n) => {
      const day = days[n - follow.length + days.length]
      if (!day) return drop(i)
      const missed = i.day !== null && i.day < today && i.day !== day
      put({ ...i, day, part: i.time ? null : partOn(state, day), examDay: exam.day, updatedAt: now, ...(missed ? { slips: [...new Set([...(i.slips ?? []), i.day!])].sort() } : {}) })
    })
  }

  for (const exam of exams) {
    if (exam.day <= today || exam.day > addDays(today, AHEAD) || study.some((i) => exam.ids.includes(i.exam!))) continue
    const days = pick(state, exam, size(exam).blocks, now, new Set())
    days.forEach((day, n) =>
      put({
        id: `study-${exam.id}-${n + 1}`, title: title(STAGES[days.length][n], exam.subject), day, part: partOn(state, day), time: null, minutes: MINUTES,
        kind: 'study', fixed: false, by: 'auto', exam: exam.id, examDay: exam.day, doneAt: null, createdAt: Date.parse(exam.day), updatedAt: 1,
      }),
    )
  }
  return [...changed.values()]
}
