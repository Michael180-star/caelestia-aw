import type { Feed, PlanItem, PlanSeries, Routine, Task } from '../types'
import { readSet } from '../learn/format'
import type { LearnState, Reviews } from '../learn/progress'
import { checkedText, guideText, learningText, learnLines } from '../learn/text'
import type { StudySet, StudySubject } from '../learn/types'
import { changePlan } from '../plan/change'
import { planText } from '../plan/text'
import type { PlanState } from '../plan/view'
import { standing } from '../standing'

type Docs = Record<string, string | null>
type Input = Record<string, unknown>
type Answer = { text: string; queue: boolean }

const byId = <T extends { id: string }>(rows: T[]): Record<string, T> => Object.fromEntries(rows.map((r) => [r.id, r]))

const reader = (docs: Docs) => ({
  read: <T>(path: string, fallback: T): T => (docs[path] ? (JSON.parse(docs[path]) as T) : fallback),
  under: (dir: string) => Object.keys(docs).filter((path) => path.startsWith(dir)),
})

function planState(docs: Docs): PlanState {
  const { read, under } = reader(docs)
  return {
    plan: byId(under('state/plan/').flatMap((path) => read<PlanItem[]>(path, []))),
    series: byId(read<PlanSeries[]>('state/series.json', [])),
    feeds: byId(under('state/feeds/').flatMap((path) => read<Feed | null>(path, null) ?? [])),
    streak: read('state/streak.json', {}),
  }
}

function learnState(docs: Docs): LearnState {
  const { read, under } = reader(docs)
  const idOf = (path: string) => path.split('/').pop()!.replace('.json', '')
  return {
    ...planState(docs),
    subjects: byId(read<StudySubject[]>('state/learn/subjects.json', [])),
    sets: byId(under('state/learn/sets/').flatMap((path) => read<StudySet | null>(path, null) ?? [])),
    reviews: Object.fromEntries(under('state/learn/progress/').map((path) => [idOf(path), read<Reviews[string]>(path, {})])),
  }
}

export function list_plan(docs: Docs, input: Input): Answer {
  const s = learnState(docs)
  return { text: planText(s, Date.now(), input, learnLines(s, Date.now())), queue: false }
}

export function stand(docs: Docs, { days }: { days?: number }): Answer {
  const { read, under } = reader(docs)
  const now = Date.now()
  const tasks = byId(under('state/tasks/').flatMap((path) => read<Task | null>(path, null) ?? []))
  const s = { ...learnState(docs), tasks, routines: byId(read<Routine[]>('state/routines.json', [])) }
  return { text: standing(s, now, { learning: learnLines(s, now), days }), queue: false }
}

export function change_plan(docs: Docs, input: Input): Answer {
  const { items, series, text } = changePlan(planState(docs), String(input.changes), Date.now())
  return { text: text.replace(/^- neu \[[^\]]+\]/gm, '- neu'), queue: items.length + series.length > 0 }
}

export const learn_guide = (docs: Docs): Answer => ({ text: guideText(docs['.ensemble/LERNEN.md'] ?? '', learnState(docs), docs['memory/lernen.md'] ?? ''), queue: false })

export const list_learning = (docs: Docs, input: Input): Answer => ({ text: learningText(learnState(docs), Date.now(), input), queue: false })

export function save_study_set(docs: Docs, input: Input): Answer {
  const id = typeof input.set === 'string' ? input.set.trim() : ''
  const old = learnState(docs).sets[id]
  if (typeof input.text !== 'string' || !input.text.trim()) return { text: 'Fehler: Gib mit file oder text an, was gespeichert werden soll.', queue: false }
  if (id && (!old || old.deletedAt)) return { text: `Fehler: Das Lernset ${id} gibt es nicht. list_learning zeigt alle Kennungen.`, queue: false }
  const { set, problems } = readSet(input.text)
  const { text, ok } = checkedText(set, problems, !!old)
  return { text, queue: ok }
}
