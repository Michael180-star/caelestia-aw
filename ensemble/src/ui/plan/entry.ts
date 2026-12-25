import { addPlan, addSeries, endSeries, removePlan } from '../../core/plan/actions'
import { linesOf, parseEntry, type Chip, type Entry } from '../../core/plan/parse'
import { dayKey } from '../../core/time'
import type { PlanItem, PlanSeries, Settings } from '../../core/types'

type Lang = Settings['language']
export interface Added {
  items: PlanItem[]
  series: PlanSeries[]
}

const later = (shown: string | null, now: number) => (shown && shown > dayKey(now) ? shown : null)

export function readEntry(text: string, now: number, lang: Lang, ignore: Chip[], shown: string | null): { lines: number; entry: Entry | null; more: boolean } {
  const entries = linesOf(text).map((line, _, all) => parseEntry(line, now, lang, all.length > 1 ? [] : ignore, later(shown, now)))
  return { lines: entries.length, entry: entries.length === 1 ? entries[0] : null, more: entries.some((e) => e.more) }
}

export function addEntries(text: string, lang: Lang, ignore: Chip[], shown: string | null): Added {
  const now = Date.now()
  const lines = linesOf(text)
  const added: Added = { items: [], series: [] }
  for (const line of lines) {
    const { title, day, repeat, until, part, time, minutes, kind } = parseEntry(line, now, lang, lines.length > 1 ? [] : ignore, later(shown, now))
    const values = { title, part: time ? null : part, time, minutes }
    if (repeat) added.series.push(addSeries({ ...values, days: repeat, ...(day ? { from: day } : {}), ...(until ? { until } : {}) }))
    else added.items.push(addPlan({ ...values, kind, day: day ?? shown }))
  }
  return added
}

export function undoEntries({ items, series }: Added): void {
  items.forEach((i) => removePlan(i.id))
  series.forEach((x) => endSeries(x.id))
}
