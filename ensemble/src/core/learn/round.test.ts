import { describe, expect, it } from 'vitest'
import { initialState, type State } from '../store'
import type { Review } from './recall'
import { advance, answered, bricksOf, choicesOf, corrected, current, finished, formOf, progressOf, shuffled, startRound, summaryOf, variants, type Round } from './round'
import type { Card, Exercise, StudySet } from './types'

const DAY = 86_400_000
const NOW = new Date(2026, 0, 12, 16).getTime()
const rev = (patch: Partial<Review> = {}): Review => ({ s: 1, d: 5, last: NOW - 3 * DAY, reps: 2, lapses: 0, hits: 1, ...patch })
const card = (id: string, topic = 'A', patch: Partial<Card> = {}): Card => ({ id, topic, kind: 'card', ask: `Frage ${id}`, answer: `Eine ganz lange Antwort auf die Frage ${id}`, ...patch })
const calc = (id: string, topic = 'A'): Exercise => ({ id, topic, kind: 'calc', ask: '<a>?', values: [['a', '1..9']], result: 'a', tolerance: '2 %', steps: [], slips: [], probe: 'a = 1 -> 1' })
const make = (tasks: Exercise[], id = 'l1'): StudySet => ({ id, subject: 'f1', title: id, sources: [], sheet: '', tasks, createdAt: 1, updatedAt: 1 })
const state = (sets: StudySet[], reviews: State['reviews'] = {}): State => ({ ...initialState(), sets: Object.fromEntries(sets.map((x) => [x.id, x])), reviews })
const many = (n: number, topic = 'A', from = 0) => Array.from({ length: n }, (_, i) => card(`${topic.toLowerCase()}${String(i + from).padStart(2, '0')}`, topic))
const start = (s: State, mode: Round['mode'] = 'learn', exam: string | null = null) => startRound(s, { sets: Object.keys(s.sets), mode, exam, now: NOW, seed: 5 })
const ids = (round: Round | null) => round!.slots.map((x) => x.task)

describe('choosing tasks', () => {
  it('starts with new ones when nothing is due', () => {
    const round = start(state([make(many(30))]))
    expect(ids(round)).toHaveLength(10)
    expect([...ids(round)].sort()).toEqual(many(10).map((c) => c.id))
  })

  it('mixes what is due with some new ones', () => {
    const tasks = many(30)
    const round = start(state([make(tasks)], { l1: Object.fromEntries(tasks.slice(0, 20).map((t) => [t.id, rev()])) }))
    const seen = new Set(tasks.slice(0, 20).map((t) => t.id))
    expect(ids(round)).toHaveLength(12)
    expect(ids(round).filter((id) => !seen.has(id))).toHaveLength(4)
  })

  it('takes the shakiest first', () => {
    const tasks = many(20)
    const reviews = Object.fromEntries(tasks.map((t, i) => [t.id, rev({ s: i < 12 ? 0.5 : 2 })]))
    expect([...ids(start(state([make(tasks)], { l1: reviews })))].sort()).toEqual(tasks.slice(0, 12).map((t) => t.id))
  })

  it('hurries with new ones before an exam', () => {
    const tasks = many(40)
    const reviews = { l1: Object.fromEntries(tasks.slice(0, 20).map((t) => [t.id, rev()])) }
    const fresh = (exam: string) => ids(start(state([make(tasks)], reviews), 'learn', exam)).filter((id) => Number(id.slice(1)) >= 20).length
    expect(fresh('2026-01-14')).toBe(8)
    expect(fresh('2026-02-10')).toBe(3)
  })

  it('counts long tasks as more work', () => {
    const round = start(state([make(Array.from({ length: 20 }, (_, i) => calc(`c${String(i).padStart(2, '0')}`)))]))
    expect(ids(round).length).toBeLessThanOrEqual(6)
    expect(ids(round).length).toBeGreaterThanOrEqual(5)
  })

  it('practises ahead when everything sits', () => {
    const tasks = many(3)
    const round = start(state([make(tasks)], { l1: Object.fromEntries(tasks.map((t) => [t.id, rev({ s: 50, last: NOW })])) }))
    expect(ids(round)).toHaveLength(3)
  })

  it('takes only shaky ones for weaknesses', () => {
    const tasks = many(5)
    const reviews = { l1: { a00: rev({ hits: 0, lapses: 1, last: NOW }), a01: rev({ s: 50, hits: 3, last: NOW }), a02: rev({ s: 0.3 }) } }
    expect(ids(start(state([make(tasks)], reviews), 'weak'))).toEqual(['a00', 'a02'])
    expect(start(state([make(tasks)]), 'weak')).toBeNull()
  })

  it('has nothing without tasks', () => {
    expect(start(state([make([])]))).toBeNull()
    expect(start(state([]))).toBeNull()
  })

  it('alternates topics and kinds and does not open with a calculation', () => {
    const tasks = [calc('c1', 'A'), calc('c2', 'A'), card('k1', 'A'), card('k2', 'B'), card('k3', 'B'), calc('c3', 'B')]
    const round = start(state([make(tasks)]))!
    const kinds = round.slots.map((x) => tasks.find((t) => t.id === x.task)!)
    expect(kinds[0].kind).toBe('card')
    const same = kinds.filter((t, i) => i && t.topic === kinds[i - 1].topic && t.kind === kinds[i - 1].kind)
    expect(same).toEqual([])
  })

  it('spreads a trial exam over all topics and asks nothing one only judges oneself', () => {
    const choice = (id: string, topic: string): Exercise => ({ id, topic, kind: 'choice', ask: id, options: [{ text: 'a', right: true }, { text: 'b', right: false }] })
    const tasks = [...many(10, 'A'), ...Array.from({ length: 30 }, (_, i) => choice(`b${i}`, 'B')), choice('d1', 'C'), choice('d2', 'C')]
    const round = start(state([make(tasks)]), 'test')!
    expect(round.slots.map((x) => x.task)).toEqual(expect.arrayContaining(['d1', 'd2']))
    expect(round.slots.some((x) => x.task.startsWith('a'))).toBe(false)
    expect(round.slots.length).toBeGreaterThan(12)
    expect(round.slots.length).toBeLessThanOrEqual(20)
  })
})

describe('the form of a task', () => {
  const ions = ['Sulfat', 'Nitrat', 'Carbonat', 'Phosphat'].map((name, i) => card(`i${i}`, 'Ionen', { ask: name, answer: `$\\ce{X${i}}$`, group: 'Ionen' }))
  const set = make([...ions, card('long'), card('short', 'A', { answer: 'Protolyse' })])

  it('starts easy and gets harder', () => {
    expect(formOf(ions[0], null, set, 'learn')).toBe('pick')
    expect(formOf(ions[0], rev({ hits: 0 }), set, 'learn')).toBe('pick')
    expect(formOf(ions[0], rev({ hits: 1 }), set, 'learn')).toBe('type')
    expect(formOf(set.tasks[4], null, set, 'learn')).toBe('flip')
    expect(formOf(set.tasks[4], rev({ hits: 3 }), set, 'learn')).toBe('flip')
    expect(formOf(set.tasks[5], null, set, 'learn')).toBe('flip')
    expect(formOf(set.tasks[5], rev(), set, 'learn')).toBe('type')
    expect(formOf(set.tasks[5], null, set, 'test')).toBe('type')
  })

  it('offers tiles for gaps at first', () => {
    const gap: Exercise = { id: 'g', topic: 'A', kind: 'gap', ask: 'Das ist [[sauer|acid]].', wrong: ['basisch', 'neutral'] }
    expect(formOf(gap, null, set, 'learn')).toBe('bricks')
    expect(formOf(gap, rev(), set, 'learn')).toBe('type')
    expect(formOf(gap, null, set, 'test')).toBe('type')
    expect(formOf({ ...gap, wrong: undefined }, null, set, 'learn')).toBe('type')
    expect([...bricksOf(gap, 3)].sort()).toEqual(['basisch', 'neutral', 'sauer'])
  })

  it('mixes the right answer with others of its group', () => {
    const choices = choicesOf(ions[1], set, 9)
    expect(choices).toHaveLength(4)
    expect(choices.filter((c) => c.right).map((c) => c.text)).toEqual(['$\\ce{X1}$'])
    expect(choicesOf(ions[1], set, 9)).toEqual(choices)
  })

  it('knows other ways to say an answer', () => {
    expect(variants('Natronlauge (NaOH)')).toEqual(['Natronlauge (NaOH)', 'Natronlauge', 'NaOH'])
    expect(variants('Proton / $\\ce{H+}$')).toEqual(['Proton / $\\ce{H+}$', 'Proton', '$\\ce{H+}$'])
    expect(variants('Eisen(II)-oxid')).toEqual(['Eisen(II)-oxid'])
  })

  it('shuffles the same way for the same seed', () => {
    const list = Array.from({ length: 20 }, (_, i) => i)
    expect(shuffled(list, 4)).toEqual(shuffled(list, 4))
    expect(shuffled(list, 4)).not.toEqual(shuffled(list, 5))
    expect([...shuffled(list, 4)].sort((a, b) => a - b)).toEqual(list)
  })
})

describe('going through', () => {
  const s = state([make(many(6))])
  const play = (round: Round, rights: boolean[]) => rights.reduce((r, right) => advance(answered(r, { right, before: null })), round)

  it('brings a wrong one back after some others, until it is right', () => {
    let round = start(s)!
    const first = round.slots[0].task
    round = answered(round, { right: false, before: null })
    expect(round.slots).toHaveLength(7)
    expect(round.slots[4]).toMatchObject({ task: first, again: true })
    expect(round.slots[4].seed).not.toBe(round.slots[0].seed)
    round = play(advance(round), [true, true, true, false, true, true, true])
    expect(finished(round)).toBe(true)
    expect(round.slots).toHaveLength(8)
    expect(progressOf(round)).toEqual({ done: 6, total: 6 })
    expect(summaryOf(round)).toMatchObject({ right: 5, total: 6, missed: [{ set: 'l1', task: first }] })
  })

  it('gives up on a task after three more tries', () => {
    let round = start(state([make(many(1))]))!
    for (let i = 0; i < 4; i++) round = advance(answered(round, { right: false, before: null }))
    expect(finished(round)).toBe(true)
    expect(progressOf(round)).toEqual({ done: 1, total: 1 })
  })

  it('takes a wrong verdict back', () => {
    let round = answered(start(s)!, { right: false, before: null })
    round = corrected(round)
    expect(round.slots).toHaveLength(6)
    expect(round.answers).toMatchObject([{ right: true }])
    expect(summaryOf(advance(round))).toMatchObject({ right: 1 })
  })

  it('does not repeat in a trial exam', () => {
    const choice = (id: string): Exercise => ({ id, topic: 'A', kind: 'choice', ask: id, options: [{ text: 'a', right: true }, { text: 'b', right: false }] })
    let round = start(state([make([choice('a'), choice('b')])]), 'test')!
    round = play(round, [false, true])
    expect(finished(round)).toBe(true)
    expect(summaryOf(round)).toMatchObject({ right: 1, total: 2 })
  })

  it('shows progress that never goes back', () => {
    let round = start(s)!
    const seen = [0]
    for (const right of [true, false, true, true, true, true, true]) {
      round = answered(round, { right, before: null })
      seen.push(progressOf(round).done)
      round = advance(round)
    }
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(current(round)).toBeNull()
  })
})
