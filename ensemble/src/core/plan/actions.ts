import { commit } from '../actions'
import { shortId } from '../ids'
import { store } from '../store'
import { mergeStreak } from '../sync/merge'
import { paths } from '../sync/docs'
import { dayKey } from '../time'
import type { DayResult, Feed, PlanItem, PlanSeries } from '../types'
import { addDays } from './days'
import { findIn } from './view'

export type PlanInput = Pick<PlanItem, 'title'> & Partial<Pick<PlanItem, 'note' | 'day' | 'part' | 'time' | 'minutes' | 'kind' | 'fixed' | 'by'>>
export type SeriesInput = Omit<PlanInput, 'day'> & Pick<PlanSeries, 'days'> & Partial<Pick<PlanSeries, 'from' | 'until'>>
export type PlanPatch = Partial<Omit<PlanItem, 'id' | 'createdAt' | 'updatedAt'>>

const now = () => Date.now()

export const findPlan = (id: string): PlanItem | null => findIn(store.get(), id)

function base(input: Omit<PlanInput, 'day'>) {
  const t = now()
  const { title, note, part = null, time = null, minutes = null, kind = 'todo', fixed = time !== null, by = 'me' } = input
  return { title, ...(note ? { note } : {}), part, time, minutes, kind, fixed, by, createdAt: t, updatedAt: t }
}

function save(item: PlanItem): PlanItem {
  commit((s) => ({ plan: { ...s.plan, [item.id]: item } }), [paths.plan(item.createdAt)])
  return item
}

export function addPlan(input: PlanInput): PlanItem {
  return save({ id: shortId('p'), day: input.day ?? null, doneAt: null, ...base(input) })
}

export function putPlan(items: PlanItem[]): void {
  if (items.length) commit((s) => ({ plan: { ...s.plan, ...Object.fromEntries(items.map((i) => [i.id, i])) } }), [...new Set(items.map((i) => paths.plan(i.createdAt)))])
}

const PLANNED = ['title', 'day', 'part', 'time', 'minutes'] as const

export function patchPlan(id: string, patch: PlanPatch): PlanItem | null {
  const item = findPlan(id)
  if (!item) return null
  const mine = item.by === 'auto' && PLANNED.some((k) => k in patch && patch[k] !== item[k])
  return save({ ...item, ...(mine ? { by: 'me' } : {}), ...patch, updatedAt: now() })
}

export function movePlan(id: string, day: string | null, patch: PlanPatch = {}): PlanItem | null {
  const item = findPlan(id)
  if (!item) return null
  const missed = item.day !== null && item.day !== day && item.doneAt === null && item.day < dayKey(now())
  return patchPlan(id, { ...patch, day, ...(missed ? { slips: [...new Set([...(item.slips ?? []), item.day!])].sort() } : {}) })
}

export function tickPlan(id: string, done: boolean): PlanItem | null {
  const item = findPlan(id)
  if (!item) return null
  const t = now()
  return patchPlan(id, { day: item.day ?? dayKey(t), doneAt: done ? t : null, tickAt: t })
}

export function removePlan(id: string): void {
  patchPlan(id, { deletedAt: now() })
}

export function restorePlan(item: PlanItem): PlanItem {
  const { series: _series, exam: _exam, examDay: _examDay, deletedAt: _deletedAt, ...rest } = item
  const t = now()
  return save({ ...rest, id: shortId('p'), createdAt: t, updatedAt: t })
}

function saveSeries(series: PlanSeries): PlanSeries {
  commit((s) => ({ series: { ...s.series, [series.id]: series } }), [paths.series])
  return series
}

export function addSeries(input: SeriesInput): PlanSeries {
  const { days, from = dayKey(now()), until } = input
  return saveSeries({ id: shortId('s'), ...base(input), days: [...new Set(days)].sort(), from, ...(until ? { until } : {}) })
}

export function patchSeries(id: string, patch: Partial<Omit<PlanSeries, 'id' | 'createdAt' | 'updatedAt'>>): PlanSeries | null {
  const series = store.get().series[id]
  return series && !series.deletedAt ? saveSeries({ ...series, ...patch, updatedAt: now() }) : null
}

export function endSeries(id: string): void {
  patchSeries(id, { until: addDays(dayKey(now()), -1) })
}

export function setFeed(feed: Feed): void {
  commit((s) => ({ feeds: { ...s.feeds, [feed.id]: feed } }), [paths.feed(feed.id)])
}

export function markDays(days: Record<string, DayResult>): void {
  const current = store.get().streak
  const next = mergeStreak(current, days)
  if (Object.entries(next).some(([day, result]) => current[day] !== result)) commit(() => ({ streak: next }), [paths.streak])
}
