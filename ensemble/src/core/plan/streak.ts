import { dayKey } from '../time'
import type { DayResult, PlanItem } from '../types'
import { addDays, graceEnd } from './days'
import { itemsOn, progressOn, type PlanState } from './view'

export const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365]
const SHIELD_EVERY = 7
export const SHIELDS_MAX = 2
const LOOK_BACK = 30

export interface Streak {
  current: number
  best: number
  shields: number
  saved: string[]
  runs: [from: string, to: string][]
  reached: number
  next: number
  today: DayResult | 'open' | null
  pending: string | null
}

export type DayMark = DayResult | 'saved' | 'open' | 'planned' | null

export function resultOf(s: PlanState, day: string, now: number): DayResult | 'open' | null {
  const end = graceEnd(day)
  const counts = (i: PlanItem) => i.kind !== 'test' && (!i.deletedAt || i.deletedAt >= end)
  const stored = Object.values(s.plan).filter((i) => (i.day === day || i.slips?.includes(day)) && counts(i))
  const items = [...stored, ...itemsOn(s, day).filter((i) => !s.plan[i.id] && counts(i))]
  if (!items.length) return null
  if (items.every((i) => i.doneAt !== null && i.doneAt < end)) return 'kept'
  return now < end ? 'open' : 'missed'
}

export function closeDays(s: PlanState, now: number, syncedAt: number): Record<string, DayResult> {
  const today = dayKey(now)
  const closed: Record<string, DayResult> = {}
  for (let day = addDays(today, -LOOK_BACK); day < today; day = addDays(day, 1)) {
    if (s.streak[day] === 'kept') continue
    const result = resultOf(s, day, now)
    if (result === 'kept' || (result === 'missed' && !s.streak[day] && syncedAt >= graceEnd(day))) closed[day] = result
  }
  return closed
}

export function streakOf(s: PlanState, now: number): Streak {
  const today = dayKey(now)
  const yesterday = addDays(today, -1)
  const [last, current] = [yesterday, today].map((day) => resultOf(s, day, now))
  const days = { ...s.streak, ...(last === 'kept' ? { [yesterday]: last } : {}) }
  delete days[today]
  if (current === 'kept') days[today] = current

  let [run, best, row, shields] = [0, 0, 0, 0]
  const saved: string[] = []
  const runs: Streak['runs'] = []
  let live: Streak['runs'][number] | null = null
  for (const day of Object.keys(days).sort()) {
    if (days[day] === 'kept') {
      if (live) live[1] = day
      else runs.push((live = [day, day]))
      best = Math.max(best, ++run)
      if (++row % SHIELD_EVERY === 0) shields = Math.min(SHIELDS_MAX, shields + 1)
      continue
    }
    row = 0
    if (shields) {
      shields--
      saved.push(day)
      if (live) live[1] = day
    } else [run, live] = [0, null]
  }
  const year = MILESTONES[MILESTONES.length - 1]
  return {
    current: run,
    best,
    shields,
    saved,
    runs,
    reached: MILESTONES.filter((m) => m <= best).at(-1) ?? 0,
    next: MILESTONES.find((m) => m > run) ?? (Math.floor(run / year) + 1) * year,
    today: current,
    pending: last === 'open' ? yesterday : null,
  }
}

export function linkOf(streak: Streak, day: string): { before: boolean; after: boolean } {
  const run = streak.runs.find(([from, to]) => from <= day && day <= to)
  return { before: !!run && run[0] < day, after: !!run && day < run[1] }
}

export function markOf(s: PlanState, streak: Streak, day: string, now: number): DayMark {
  const today = dayKey(now)
  if (day > today) return progressOn(s, day).total ? 'planned' : null
  if (day === today) return streak.today
  if (streak.saved.includes(day)) return 'saved'
  return s.streak[day] ?? resultOf(s, day, now)
}
