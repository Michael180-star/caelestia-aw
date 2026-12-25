import { commit } from '../actions'
import { shortId } from '../ids'
import { store } from '../store'
import { mergeStreak } from '../sync/merge'
import { paths } from '../sync/docs'
import type { DayResult, Feed, PlanItem, PlanSeries } from '../types'
import { ended, moved, newItem, newSeries, patched, ticked, type PlanInput, type PlanPatch, type SeriesInput } from './edit'
import { findIn } from './view'

const now = () => Date.now()

export const findPlan = (id: string): PlanItem | null => findIn(store.get(), id)

export function putPlan(items: PlanItem[]): void {
  if (items.length) commit((s) => ({ plan: { ...s.plan, ...Object.fromEntries(items.map((i) => [i.id, i])) } }), [...new Set(items.map((i) => paths.plan(i.createdAt)))])
}

export function putSeries(list: PlanSeries[]): void {
  if (list.length) commit((s) => ({ series: { ...s.series, ...Object.fromEntries(list.map((x) => [x.id, x])) } }), [paths.series])
}

function save(item: PlanItem): PlanItem {
  putPlan([item])
  return item
}

function change(id: string, next: (item: PlanItem) => PlanItem): PlanItem | null {
  const item = findPlan(id)
  return item && save(next(item))
}

export const addPlan = (input: PlanInput): PlanItem => save(newItem(input, now()))
export const patchPlan = (id: string, patch: PlanPatch) => change(id, (i) => patched(i, patch, now()))
export const movePlan = (id: string, day: string | null, patch: PlanPatch = {}) => change(id, (i) => moved(i, day, patch, now()))
export const tickPlan = (id: string, done: boolean) => change(id, (i) => ticked(i, done, now()))
export const removePlan = (id: string) => void patchPlan(id, { deletedAt: now() })

export function restorePlan(item: PlanItem): PlanItem {
  const { series: _series, exam: _exam, examDay: _examDay, deletedAt: _deletedAt, ...rest } = item
  const t = now()
  return save({ ...rest, id: shortId('p'), createdAt: t, updatedAt: t })
}

export function addSeries(input: SeriesInput): PlanSeries {
  const series = newSeries(input, now())
  putSeries([series])
  return series
}

export function patchSeries(id: string, patch: Partial<Omit<PlanSeries, 'id' | 'createdAt' | 'updatedAt'>>): PlanSeries | null {
  const series = store.get().series[id]
  if (!series || series.deletedAt) return null
  const next = { ...series, ...patch, updatedAt: now() }
  putSeries([next])
  return next
}

export function endSeries(id: string): void {
  const s = store.get()
  if (!s.series[id] || s.series[id].deletedAt) return
  const { series, items } = ended(s, s.series[id], now())
  putSeries([series])
  putPlan(items)
}

export function setFeed(feed: Feed): void {
  commit((s) => ({ feeds: { ...s.feeds, [feed.id]: feed } }), [paths.feed(feed.id)])
}

export function markDays(days: Record<string, DayResult>): void {
  const current = store.get().streak
  const next = mergeStreak(current, days)
  if (Object.entries(next).some(([day, result]) => current[day] !== result)) commit(() => ({ streak: next }), [paths.streak])
}
