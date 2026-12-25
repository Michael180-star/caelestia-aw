import type { State } from '../store'
import { dayKey } from '../time'
import type { DayPart, FeedEvent, PlanItem, PlanSeries } from '../types'
import { addDays, graceEnd, isDay, weekday } from './days'
import { isBig, sameSubject, subjectOf } from './subjects'

export type PlanState = Pick<State, 'plan' | 'series' | 'feeds' | 'streak'>

export interface School {
  from: string
  to: string
  lessons: FeedEvent[]
  off: FeedEvent[]
}

export interface Exam {
  id: string
  ids: string[]
  day: string
  title: string
  note?: string
  subject: string
  from: string
  big: boolean
  item?: string
}

export type PlanRow =
  | { type: 'school'; id: string; school: School }
  | { type: 'event'; id: string; event: FeedEvent }
  | { type: 'exam'; id: string; exam: Exam }
  | { type: 'item'; id: string; item: PlanItem }

const live = (entry: { deletedAt?: number }) => !entry.deletedAt
const tickable = (i: PlanItem) => i.kind !== 'test'

export function occurs(series: PlanSeries, day: string): boolean {
  return live(series) && series.days.includes(weekday(day)) && day >= series.from && (!series.until || day <= series.until)
}

function occurrence(series: PlanSeries, day: string): PlanItem {
  const { days: _days, from: _from, until: _until, ...rest } = series
  return { ...rest, id: `${series.id}@${day}`, series: series.id, day, doneAt: null, createdAt: Date.parse(day) }
}

export function findIn(s: PlanState, id: string): PlanItem | null {
  const item = s.plan[id]
  if (item) return live(item) ? item : null
  const [seriesId, day] = id.split('@')
  const series = s.series[seriesId]
  return day && isDay(day) && series && occurs(series, day) ? occurrence(series, day) : null
}

const open = (s: PlanState, day: string) => Object.values(s.series).filter((x) => occurs(x, day) && !s.plan[`${x.id}@${day}`]).map((x) => occurrence(x, day))

export function itemsOn(s: PlanState, day: string): PlanItem[] {
  return [...Object.values(s.plan).filter((i) => i.day === day && live(i)), ...open(s, day)]
}

export function progressOn(s: PlanState, day: string): { done: number; total: number } {
  const items = itemsOn(s, day).filter(tickable)
  return { done: items.filter((i) => i.doneAt !== null).length, total: items.length }
}

export function inbox(s: PlanState): PlanItem[] {
  return Object.values(s.plan)
    .filter((i) => i.day === null && live(i) && i.doneAt === null)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function overdue(s: PlanState, now: number): PlanItem[] {
  const today = dayKey(now)
  const yesterday = addDays(today, -1)
  const late = Object.values(s.plan).filter((i) => i.day !== null && i.day < today && live(i) && i.doneAt === null && tickable(i))
  return [...late, ...(now < graceEnd(yesterday) ? open(s, yesterday) : [])].sort((a, b) => a.day!.localeCompare(b.day!) || a.createdAt - b.createdAt)
}

const events = (s: PlanState) => Object.values(s.feeds).flatMap((f) => (f.off ? [] : f.events))
const byTime = (a: FeedEvent, b: FeedEvent) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)

export function schoolOn(s: PlanState, day: string): School | null {
  const all = events(s).filter((e) => e.day === day && e.kind === 'lesson').sort(byTime)
  if (!all.length) return null
  const lessons = all.filter((e) => e.state !== 'cancelled')
  return { from: lessons[0]?.from ?? '', to: lessons.reduce((end, e) => (e.to > end ? e.to : end), ''), lessons, off: all.filter((e) => e.state === 'cancelled') }
}

export function eventsOn(s: PlanState, day: string): FeedEvent[] {
  return events(s).filter((e) => e.day === day && e.kind === 'event' && e.state !== 'cancelled').sort(byTime)
}

export function holidayOn(s: PlanState, day: string): string | null {
  for (const f of Object.values(s.feeds)) if (!f.off) for (const h of f.holidays) if (h.from <= day && day <= h.to) return h.name
  return null
}

export function examsBetween(s: PlanState, from: string, to: string): Exam[] {
  const within = (day: string | null): day is string => day !== null && day >= from && day <= to
  const exams: Exam[] = []
  const add = (exam: Exam) => {
    const twin = exams.find((e) => e.day === exam.day && sameSubject(e.title, exam.title))
    if (!twin) return void exams.push(exam)
    twin.ids.push(...exam.ids)
    twin.big ||= exam.big
    twin.item ??= exam.item
    twin.from ||= exam.from
  }
  for (const e of events(s)) {
    if (e.kind !== 'exam' || e.state === 'cancelled' || !within(e.day)) continue
    add({ id: e.id, ids: [e.id], day: e.day, title: e.title, ...(e.note ? { note: e.note } : {}), subject: subjectOf(e.title) || e.title, from: e.from, big: isBig(`${e.title} ${e.note ?? ''}`) })
  }
  for (const i of Object.values(s.plan)) {
    if (i.kind !== 'test' || !live(i) || !within(i.day)) continue
    add({ id: i.id, ids: [i.id], day: i.day, title: i.title, ...(i.note ? { note: i.note } : {}), subject: subjectOf(i.title) || i.title, from: i.time ?? '', big: isBig(i.title), item: i.id })
  }
  return exams.sort((a, b) => a.day.localeCompare(b.day) || a.from.localeCompare(b.from))
}

export const PART_START: Record<DayPart, number> = { morning: 8 * 60, afternoon: 14 * 60, evening: 19 * 60 }
const ALL_DAY = -1
const SOME_TIME = 24 * 60

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

const clock = (time: string, fallback: number) => (time ? minutesOf(time) : fallback)

export function rowsOn(s: PlanState, day: string): PlanRow[] {
  const rows: [number, PlanRow][] = []
  const school = schoolOn(s, day)
  if (school) rows.push([clock(school.from, ALL_DAY), { type: 'school', id: `school-${day}`, school }])
  for (const event of eventsOn(s, day)) rows.push([clock(event.from, ALL_DAY), { type: 'event', id: event.id, event }])
  for (const exam of examsBetween(s, day, day)) rows.push([clock(exam.from, ALL_DAY), { type: 'exam', id: exam.id, exam }])
  for (const item of itemsOn(s, day).filter(tickable).sort((a, b) => a.createdAt - b.createdAt)) rows.push([item.time ? minutesOf(item.time) : item.part ? PART_START[item.part] : SOME_TIME, { type: 'item', id: item.id, item }])
  return rows.sort((a, b) => a[0] - b[0]).map(([, row]) => row)
}
