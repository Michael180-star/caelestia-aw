import { shortId } from '../ids'
import { dayKey } from '../time'
import type { PlanItem, PlanSeries } from '../types'
import { addDays } from './days'
import type { PlanState } from './view'

export type PlanInput = Pick<PlanItem, 'title'> & Partial<Pick<PlanItem, 'note' | 'day' | 'part' | 'time' | 'minutes' | 'kind' | 'fixed' | 'by'>>
export type SeriesInput = Omit<PlanInput, 'day'> & Pick<PlanSeries, 'days'> & Partial<Pick<PlanSeries, 'from' | 'until'>>
export type PlanPatch = Partial<Omit<PlanItem, 'id' | 'createdAt' | 'updatedAt'>>

function base(input: Omit<PlanInput, 'day'>, now: number) {
  const { title, note, part = null, time = null, minutes = null, kind = 'todo', fixed = time !== null, by = 'me' } = input
  return { title, ...(note ? { note } : {}), part, time, minutes, kind, fixed, by, createdAt: now, updatedAt: now }
}

export const newItem = (input: PlanInput, now: number): PlanItem => ({ id: shortId('p'), day: input.day ?? null, doneAt: null, ...base(input, now) })

export function newSeries(input: SeriesInput, now: number): PlanSeries {
  const { days, from = dayKey(now), until } = input
  return { id: shortId('s'), ...base(input, now), days: [...new Set(days)].sort(), from, ...(until ? { until } : {}) }
}

const PLANNED = ['title', 'day', 'part', 'time', 'minutes'] as const

export function patched(item: PlanItem, patch: PlanPatch, now: number): PlanItem {
  const mine = item.by === 'auto' && PLANNED.some((k) => k in patch && patch[k] !== item[k])
  return { ...item, ...(mine ? { by: 'me' } : {}), ...patch, updatedAt: now }
}

export function moved(item: PlanItem, day: string | null, patch: PlanPatch, now: number): PlanItem {
  const missed = item.day !== null && item.day !== day && item.doneAt === null && item.day < dayKey(now)
  return patched(item, { ...patch, day, ...(missed ? { slips: [...new Set([...(item.slips ?? []), item.day!])].sort() } : {}) }, now)
}

export const ticked = (item: PlanItem, done: boolean, now: number): PlanItem => patched(item, { day: item.day ?? dayKey(now), doneAt: done ? now : null, tickAt: now }, now)

export function ended(s: PlanState, series: PlanSeries, now: number): { series: PlanSeries; items: PlanItem[] } {
  const today = dayKey(now)
  const coming = Object.values(s.plan).filter((i) => i.series === series.id && !i.deletedAt && i.doneAt === null && i.day !== null && i.day >= today)
  return { series: { ...series, until: addDays(today, -1), updatedAt: now }, items: coming.map((i) => patched(i, { deletedAt: now }, now)) }
}
