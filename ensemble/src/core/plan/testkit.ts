import type { Feed, FeedEvent, PlanItem, PlanSeries } from '../types'
import type { PlanState } from './view'

let n = 0

export const item = (over: Partial<PlanItem> & Pick<PlanItem, 'title'>): PlanItem => ({
  id: `p${++n}`, day: null, part: null, time: null, minutes: null, kind: 'todo', fixed: false, by: 'me', doneAt: null, createdAt: 1000 + n, updatedAt: 1000 + n, ...over,
})

export const series = (over: Partial<PlanSeries> & Pick<PlanSeries, 'title' | 'days'>): PlanSeries => ({
  id: `s${++n}`, from: '2026-01-01', part: null, time: null, minutes: null, kind: 'todo', fixed: false, by: 'me', createdAt: 1000 + n, updatedAt: 1000 + n, ...over,
})

export const lesson = (day: string, from: string, to: string, title: string, over: Partial<FeedEvent> = {}): FeedEvent => ({ id: `${day}-${from}-${title}`, day, from, to, title, state: 'normal', kind: 'lesson', ...over })

export const feed = (events: FeedEvent[], over: Partial<Feed> = {}): Feed => ({ id: 'untis', name: 'Testschule', events, holidays: [], fetchedAt: 1, ...over })

export const planState = (over: { items?: PlanItem[]; series?: PlanSeries[]; feeds?: Feed[]; streak?: PlanState['streak'] } = {}): PlanState => ({
  plan: Object.fromEntries((over.items ?? []).map((i) => [i.id, i])),
  series: Object.fromEntries((over.series ?? []).map((s) => [s.id, s])),
  feeds: Object.fromEntries((over.feeds ?? []).map((f) => [f.id, f])),
  streak: over.streak ?? {},
})
