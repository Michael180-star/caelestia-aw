import { commit } from '../actions'
import { shortId } from '../ids'
import { sameSubject } from '../plan/subjects'
import { store, type State } from '../store'
import { paths } from '../sync/docs'
import { printExercise } from './format'
import { setsOf, subjectsOf } from './progress'
import { review, type Grade, type Review } from './recall'
import type { Draft, Exercise, StudySet, StudySubject } from './types'

export interface Saved {
  set: StudySet
  added: number
  changed: number
  kept: number
  removed: number
}

const MAX_NAME = 60
const now = () => Date.now()
const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()
const later = (x: { updatedAt: number }) => Math.max(now(), x.updatedAt + 1)
const without = <T>(record: Record<string, T>, gone: Iterable<string>) => {
  const drop = new Set(gone)
  return Object.fromEntries(Object.entries(record).filter(([key]) => !drop.has(key)))
}

export function findSubject(name: string, s: State = store.get()): StudySubject | null {
  const all = subjectsOf(s)
  const names = (x: StudySubject) => [x.name, x.long ?? '']
  return all.find((x) => names(x).some((n) => plain(n) === plain(name))) ?? all.find((x) => names(x).some((n) => n && sameSubject(n, name))) ?? null
}

function putSubject(subject: StudySubject): StudySubject {
  commit((s) => ({ subjects: { ...s.subjects, [subject.id]: subject } }), [paths.subjects])
  return subject
}

function putSet(set: StudySet, reviews?: Record<string, Review>): StudySet {
  commit((s) => ({ sets: { ...s.sets, [set.id]: set }, ...(reviews ? { reviews: { ...s.reviews, [set.id]: reviews } } : {}) }), [paths.set(set.id), ...(reviews ? [paths.progress(set.id)] : [])])
  return set
}

export function addSubject(name: string, long?: string): StudySubject {
  const known = findSubject(name)
  if (known) return long && !known.long && plain(long) !== plain(known.name) ? putSubject({ ...known, long, updatedAt: later(known) }) : known
  const t = now()
  return putSubject({ id: shortId('f'), name: name.trim().slice(0, MAX_NAME), ...(long ? { long } : {}), createdAt: t, updatedAt: t })
}

export function patchSubject(id: string, patch: Partial<Omit<StudySubject, 'id' | 'createdAt' | 'updatedAt'>>): void {
  const subject = store.get().subjects[id]
  if (subject) putSubject({ ...subject, ...patch, updatedAt: later(subject) })
}

export function patchSet(id: string, patch: Partial<Omit<StudySet, 'id' | 'createdAt' | 'updatedAt'>>): void {
  const set = store.get().sets[id]
  if (set) putSet({ ...set, ...patch, updatedAt: later(set) })
}

export function removeSet(id: string): void {
  const set = store.get().sets[id]
  if (!set || set.deletedAt) return
  const t = now()
  commit((s) => ({ sets: { ...s.sets, [id]: { ...set, tasks: [], sheet: '', deletedAt: t, updatedAt: later(set) } }, reviews: without(s.reviews, [id]) }), [paths.set(id), paths.progress(id)])
}

export function removeSubject(id: string): void {
  for (const set of setsOf(store.get(), id)) removeSet(set.id)
  patchSubject(id, { deletedAt: now() })
}

const question = (t: Exercise) => `${t.kind}|${plain(t.ask || (t.kind === 'balance' ? t.equation : ''))}`
const unchanged = (a: Exercise, b: Exercise) => a.topic === b.topic && printExercise(a) === printExercise(b)

function taskId(used: Set<string>): string {
  for (;;) {
    const id = shortId('').slice(0, 4)
    if (!used.has(id)) return id
  }
}

export function saveSet(draft: Draft, { id, replace = false }: { id?: string; replace?: boolean } = {}): Saved {
  const asked = id ? store.get().sets[id] : undefined
  const named = asked && !asked.deletedAt ? asked : undefined
  const subject = named?.subject ?? addSubject(draft.subject).id
  const s = store.get()
  const old = named ?? setsOf(s, subject).find((x) => plain(x.title) === plain(draft.title))
  const known = old?.tasks ?? []
  const twins = new Map<Exercise, Exercise>()
  const taken = () => new Set([...twins.values()])
  for (const t of draft.tasks) {
    const twin = t.id ? known.find((k) => k.id === t.id && !taken().has(k)) : undefined
    if (twin) twins.set(t, twin)
  }
  for (const t of draft.tasks) {
    const twin = twins.has(t) ? undefined : known.find((k) => question(k) === question(t) && !taken().has(k))
    if (twin) twins.set(t, twin)
  }
  const used = new Set(known.map((k) => k.id))
  const incoming = draft.tasks.map((t): Exercise => {
    const own = twins.get(t)?.id ?? (t.id && !used.has(t.id) ? t.id : taskId(used))
    used.add(own)
    return { ...t, id: own }
  })
  const fresh = incoming.filter((_, i) => !twins.has(draft.tasks[i]))
  const before = new Map(known.map((k) => [k.id, k]))
  const changed = incoming.filter((t) => before.has(t.id) && !unchanged(before.get(t.id)!, t))
  let tasks = incoming
  if (!replace) {
    const by = new Map(incoming.map((t) => [t.id, t]))
    tasks = known.map((k) => by.get(k.id) ?? k)
    for (const t of fresh) {
      const behind = tasks.findLastIndex((x) => x.topic === t.topic)
      tasks.splice(behind === -1 ? tasks.length : behind + 1, 0, t)
    }
  }
  const stays = new Set(tasks.map((t) => t.id))
  const gone = known.filter((k) => !stays.has(k.id)).map((k) => k.id)
  const t = now()
  const set: StudySet = {
    ...(old ?? { id: shortId('l'), createdAt: t }),
    subject,
    title: draft.title,
    sources: [...new Set([...(old?.sources ?? []), ...draft.sources])],
    sheet: draft.sheet || (old?.sheet ?? ''),
    tasks,
    ...(old?.reported ? { reported: without(old.reported, [...changed.map((x) => x.id), ...gone]) } : {}),
    updatedAt: old ? later(old) : t,
  }
  const reviews = s.reviews[set.id]
  putSet(set, reviews && gone.some((x) => x in reviews) ? without(reviews, gone) : undefined)
  return { set, added: fresh.length, changed: changed.length, kept: twins.size - changed.length, removed: gone.length }
}

export function saveTask(setId: string, task: Exercise): void {
  const set = store.get().sets[setId]
  if (!set) return
  const own = task.id || taskId(new Set(set.tasks.map((t) => t.id)))
  const next = { ...task, id: own }
  const exists = set.tasks.some((t) => t.id === own)
  patchSet(setId, { tasks: exists ? set.tasks.map((t) => (t.id === own ? next : t)) : [...set.tasks, next], ...(set.reported ? { reported: without(set.reported, [own]) } : {}) })
}

export function removeTask(setId: string, id: string): void {
  const s = store.get()
  const set = s.sets[setId]
  if (!set) return
  const reviews = s.reviews[setId]
  putSet({ ...set, tasks: set.tasks.filter((t) => t.id !== id), ...(set.reported ? { reported: without(set.reported, [id]) } : {}), updatedAt: later(set) }, reviews && without(reviews, [id]))
}

export function report(setId: string, id: string, note: string | null): void {
  const reported = store.get().sets[setId]?.reported ?? {}
  patchSet(setId, { reported: note === null ? without(reported, [id]) : { ...reported, [id]: note } })
}

export function saveReview(setId: string, id: string, grade: Grade, before: Review | null = store.get().reviews[setId]?.[id] ?? null): Review {
  const next = review(before, grade, now())
  commit((s) => ({ reviews: { ...s.reviews, [setId]: { ...s.reviews[setId], [id]: next } } }), [paths.progress(setId)])
  return next
}
