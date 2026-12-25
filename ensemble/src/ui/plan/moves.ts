import { addSeries, endSeries, findPlan, movePlan, patchPlan, patchSeries, putPlan, removePlan, restorePlan, tickPlan } from '../../core/plan/actions'
import { weekday } from '../../core/plan/days'
import { store } from '../../core/store'
import { dayKey } from '../../core/time'
import type { DayPart, PlanItem, PlanKind, PlanSeries } from '../../core/types'

type Undo = () => void
export type Scope = 'once' | 'always'

export interface Draft {
  title: string
  day: string | null
  part: DayPart | null
  time: string | null
  minutes: number | null
  note: string
  fixed: boolean
  kind: PlanKind
  days: number[]
}

const today = () => dayKey(Date.now())
const seriesOf = (item: PlanItem): PlanSeries | undefined => (item.series ? store.get().series[item.series] : undefined)

export function moveTo(id: string, day: string | null): Undo | null {
  const before = findPlan(id)
  if (!before || before.day === day) return null
  movePlan(id, day)
  return () => putPlan([{ ...before, updatedAt: Date.now() }])
}

export function drop(id: string): Undo | null {
  const before = findPlan(id)
  if (!before) return null
  removePlan(id)
  return () => void restorePlan(before)
}

export function stop(id: string): Undo | null {
  const { series, plan } = store.get()
  if (!series[id] || series[id].deletedAt) return null
  endSeries(id)
  const gone = Object.values(plan).filter((i) => !i.deletedAt && store.get().plan[i.id].deletedAt)
  return () => {
    patchSeries(id, { until: series[id].until })
    gone.forEach(restorePlan)
  }
}

export const draftOf = (item: PlanItem): Draft => ({
  title: item.title, day: item.day, part: item.part, time: item.time, minutes: item.minutes, note: item.note ?? '', fixed: item.fixed, kind: item.kind, days: seriesOf(item)?.days ?? [],
})

export function saveDraft(item: PlanItem, draft: Draft, scope: Scope): void {
  const { day, days, ...was } = draftOf(item)
  const { day: nextDay, days: nextDays, ...next } = { ...draft, title: draft.title.trim() || item.title, note: draft.note.trim(), part: draft.time ? null : draft.part }
  const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) => was[key as keyof typeof was] !== value)) as Partial<typeof next>
  const series = seriesOf(item)
  if (series && scope === 'always') return saveSeries(item, series, patch, nextDays.length ? nextDays : days)
  if (!series && nextDays.length) {
    const from = nextDay ?? today()
    const { id } = addSeries({ ...next, days: nextDays, from })
    removePlan(item.id)
    if (item.doneAt !== null) tickPlan(`${id}@${from}`, true)
  } else if (nextDay !== day) movePlan(item.id, nextDay, patch)
  else if (Object.keys(patch).length) patchPlan(item.id, patch)
}

function saveSeries(item: PlanItem, series: PlanSeries, patch: Partial<Draft>, days: number[]): void {
  patchSeries(series.id, { ...patch, days: [...days].sort() })
  const own = Object.values(store.get().plan).filter((i) => i.series === series.id && !i.deletedAt && i.doneAt === null && i.day !== null && i.day >= today())
  for (const i of own) {
    if (i.id === `${series.id}@${i.day}` && !days.includes(weekday(i.day!))) removePlan(i.id)
    else patchPlan(i.id, i.id === item.id ? patch : Object.fromEntries(Object.entries(patch).filter(([key]) => (i[key as keyof PlanItem] ?? '') === (series[key as keyof PlanSeries] ?? ''))))
  }
}
