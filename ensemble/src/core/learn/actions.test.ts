import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initialState, store } from '../store'
import { allDocKeys, applyDoc, buildDoc, paths } from '../sync/docs'
import { addSubject, findSubject, patchSet, patchSubject, removeSet, removeSubject, removeTask, report, saveReview, saveSet, saveTask } from './actions'
import { readSet } from './format'
import type { Review } from './recall'
import type { Card } from './types'

const NOW = new Date(2026, 0, 12, 16).getTime()
const draft = (body: string, head = '# Säuren\nFach: AC\nQuellen: a.pdf') => readSet(`${head}\n\n## A\n\n${body}`).set
const card = (ask: string, answer: string, id = '') => `### Karte${id ? ` #${id}` : ''}\n${ask}\n= ${answer}`
const asks = (id: string) => store.get().sets[id].tasks.map((t) => t.ask)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  store.set({ ...initialState(), dirty: [] })
})

describe('saving a set', () => {
  it('creates subject and set and gives every task an id', () => {
    const { set, added, changed, kept, removed } = saveSet(draft(`${card('Eins?', '1')}\n\n${card('Zwei?', '2')}`))
    expect({ added, changed, kept, removed }).toEqual({ added: 2, changed: 0, kept: 0, removed: 0 })
    expect(store.get().subjects[set.subject]).toMatchObject({ name: 'AC' })
    expect(set.id).toMatch(/^l[0-9a-z]+$/)
    expect(set.tasks.map((t) => t.id)).toEqual([expect.stringMatching(/^[0-9a-z]{4}$/), expect.stringMatching(/^[0-9a-z]{4}$/)])
    expect(new Set(set.tasks.map((t) => t.id)).size).toBe(2)
    expect(store.get().dirty.sort()).toEqual([paths.subjects, paths.set(set.id)].sort())
  })

  it('adds to a set with the same title and keeps ids', () => {
    const first = saveSet(draft(`${card('Eins?', '1')}\n\n${card('Zwei?', '2')}`)).set
    const [one, two] = first.tasks.map((t) => t.id)
    const again = saveSet(draft(`${card('Zwei?', 'zwei')}\n\n${card('Drei?', '3')}\n\n${card('Eins, anders gefragt?', '1', one)}`, '# säuren\nFach: ac\nQuellen: b.pdf'))
    expect(again.set.id).toBe(first.id)
    expect(again).toMatchObject({ added: 1, changed: 2, kept: 0, removed: 0 })
    expect(again.set.tasks.map((t) => t.id).slice(0, 2)).toEqual([one, two])
    expect(asks(first.id)).toEqual(['Eins, anders gefragt?', 'Zwei?', 'Drei?'])
    expect(again.set.sources).toEqual(['a.pdf', 'b.pdf'])
    expect(Object.keys(store.get().subjects)).toHaveLength(1)
  })

  it('replaces everything when asked, still knowing the old ones', () => {
    const first = saveSet(draft(`${card('Eins?', '1')}\n\n${card('Zwei?', '2')}`)).set
    saveReview(first.id, first.tasks[0].id, 3)
    saveReview(first.id, first.tasks[1].id, 3)
    const again = saveSet(draft(`${card('Drei?', '3')}\n\n${card('Zwei?', '2')}`), { replace: true })
    expect(again).toMatchObject({ added: 1, changed: 0, kept: 1, removed: 1 })
    expect(asks(first.id)).toEqual(['Drei?', 'Zwei?'])
    expect(again.set.tasks[1].id).toBe(first.tasks[1].id)
    expect(Object.keys(store.get().reviews[first.id])).toEqual([first.tasks[1].id])
  })

  it('puts new tasks behind their topic and keeps the sheet when none is sent', () => {
    const { set } = saveSet(readSet(`# S\nFach: AC\n\n## Merkblatt\nWichtig\n\n## A\n\n${card('a1', '1')}\n\n## B\n\n${card('b1', '1')}`).set)
    saveSet(readSet(`# S\nFach: AC\n\n## A\n\n${card('a2', '1')}\n\n## C\n\n${card('c1', '1')}`).set)
    expect(asks(set.id)).toEqual(['a1', 'a2', 'b1', 'c1'])
    expect(store.get().sets[set.id].sheet).toBe('Wichtig')
  })

  it('writes to the set it is told, even under another title', () => {
    const { set } = saveSet(draft(card('Eins?', '1')))
    const again = saveSet(draft(card('Zwei?', '2'), '# Neuer Titel\nFach: AC'), { id: set.id })
    expect(again.set).toMatchObject({ id: set.id, title: 'Neuer Titel' })
  })

  it('finds the subject by its other names', () => {
    const chemistry = addSubject('AC', 'Anorganische Chemie')
    expect(addSubject('ac').id).toBe(chemistry.id)
    expect(findSubject('Anorganische Chemie')?.id).toBe(chemistry.id)
    expect(saveSet(draft(card('x', '1'), '# T\nFach: Anorganische Chemie')).set.subject).toBe(chemistry.id)
    expect(findSubject('Bio')).toBeNull()
  })
})

describe('changing', () => {
  const setup = () => {
    const { set } = saveSet(draft(`${card('Eins?', '1')}\n\n${card('Zwei?', '2')}`))
    store.set({ dirty: [] })
    return set
  }

  it('edits, reports and removes single tasks', () => {
    const set = setup()
    const [one, two] = set.tasks
    report(set.id, one.id, 'Antwort fehlt was')
    expect(store.get().sets[set.id].reported).toEqual({ [one.id]: 'Antwort fehlt was' })
    saveTask(set.id, { ...(one as Card), answer: 'eins' })
    expect(store.get().sets[set.id].tasks[0]).toMatchObject({ answer: 'eins' })
    expect(store.get().sets[set.id].reported).toEqual({})
    saveReview(set.id, two.id, 3)
    removeTask(set.id, two.id)
    expect(asks(set.id)).toEqual(['Eins?'])
    expect(store.get().reviews[set.id]).toEqual({})
  })

  it('saves what you answered, and corrects a verdict', () => {
    const set = setup()
    const id = set.tasks[0].id
    const wrong = saveReview(set.id, id, 1)
    expect(wrong).toMatchObject({ reps: 1, hits: 0 })
    expect(store.get().dirty).toEqual([paths.progress(set.id)])
    expect(saveReview(set.id, id, 3, null)).toMatchObject({ reps: 1, hits: 1, lapses: 0 })
  })

  it('takes tasks and progress along when a set or subject goes', () => {
    const set = setup()
    saveReview(set.id, set.tasks[0].id, 3)
    removeSet(set.id)
    expect(store.get().sets[set.id]).toMatchObject({ deletedAt: NOW, tasks: [], sheet: '' })
    expect(store.get().reviews[set.id]).toBeUndefined()
    expect(buildDoc(paths.progress(set.id), store.get())).toBeNull()
    const other = saveSet(draft(card('x', '1'), '# T\nFach: AC')).set
    removeSubject(other.subject)
    expect(store.get().subjects[other.subject].deletedAt).toBe(NOW)
    expect(store.get().sets[other.id].deletedAt).toBe(NOW)
  })

  it('makes a removed subject anew instead of filling a deleted one', () => {
    const set = setup()
    removeSubject(set.subject)
    const again = saveSet(draft(card('x', '1')))
    expect(again.set.subject).not.toBe(set.subject)
    expect(again.set.id).not.toBe(set.id)
  })

  it('patches names and settings', () => {
    const set = setup()
    patchSubject(set.subject, { long: 'Anorganische Chemie' })
    patchSet(set.id, { exam: { day: '2026-01-20', on: false } })
    expect(store.get().subjects[set.subject].long).toBe('Anorganische Chemie')
    expect(store.get().sets[set.id].exam).toEqual({ day: '2026-01-20', on: false })
    expect(store.get().dirty.sort()).toEqual([paths.subjects, paths.set(set.id)].sort())
  })
})

describe('between devices', () => {
  const rev = (last: number, patch: Partial<Review> = {}): Review => ({ s: 1, d: 5, last, reps: 1, lapses: 0, hits: 1, ...patch })

  it('travels through the repository', () => {
    const { set } = saveSet(draft(card('Eins?', '1')))
    saveReview(set.id, set.tasks[0].id, 3)
    const s = store.get()
    const keys = allDocKeys(s).filter((k) => k.startsWith('/learn/'))
    expect(keys.sort()).toEqual([paths.subjects, paths.set(set.id), paths.progress(set.id)].sort())
    let other = initialState()
    for (const key of keys) other = { ...other, ...applyDoc(key, buildDoc(key, s)!, other) }
    expect(other).toMatchObject({ subjects: s.subjects, sets: s.sets, reviews: s.reviews })
  })

  it('keeps the newer answer of each task', () => {
    const local = { ...initialState(), reviews: { l1: { a: rev(10), b: rev(30) } } }
    const merged = applyDoc(paths.progress('l1'), JSON.stringify({ a: rev(20, { reps: 2 }), b: rev(5), c: rev(1) }), local)
    expect(merged.reviews?.l1).toEqual({ a: rev(20, { reps: 2 }), b: rev(30), c: rev(1) })
  })

  it('keeps the newer version of a set', () => {
    const { set } = saveSet(draft(card('Eins?', '1')))
    const s = store.get()
    const old = { ...set, title: 'Alt', updatedAt: NOW - 1 }
    const fresh = { ...set, title: 'Neu', updatedAt: NOW + 1 }
    expect(applyDoc(paths.set(set.id), JSON.stringify(old), s).sets?.[set.id].title).toBe('Säuren')
    expect(applyDoc(paths.set(set.id), JSON.stringify(fresh), s).sets?.[set.id].title).toBe('Neu')
  })
})
