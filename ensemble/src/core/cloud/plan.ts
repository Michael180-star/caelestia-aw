import type { Feed, PlanItem, PlanSeries } from '../types'
import { changePlan } from '../plan/change'
import { planText } from '../plan/text'
import type { PlanState } from '../plan/view'

type Docs = Record<string, string | null>
type Input = Record<string, unknown>

const byId = <T extends { id: string }>(rows: T[]): Record<string, T> => Object.fromEntries(rows.map((r) => [r.id, r]))

function planState(docs: Docs): PlanState {
  const read = <T>(path: string, fallback: T): T => (docs[path] ? (JSON.parse(docs[path]) as T) : fallback)
  const under = (dir: string) => Object.keys(docs).filter((path) => path.startsWith(dir))
  return {
    plan: byId(under('state/plan/').flatMap((path) => read<PlanItem[]>(path, []))),
    series: byId(read<PlanSeries[]>('state/series.json', [])),
    feeds: byId(under('state/feeds/').flatMap((path) => read<Feed | null>(path, null) ?? [])),
    streak: read('state/streak.json', {}),
  }
}

export const list_plan = (docs: Docs, input: Input) => ({ text: planText(planState(docs), Date.now(), input), queue: false })

export function change_plan(docs: Docs, input: Input): { text: string; queue: boolean } {
  const { items, series, text } = changePlan(planState(docs), String(input.changes), Date.now())
  return { text: text.replace(/^- neu \[[^\]]+\]/gm, '- neu'), queue: items.length + series.length > 0 }
}
