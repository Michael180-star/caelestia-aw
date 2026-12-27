import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSet } from '../../core/learn/actions'
import { readSet } from '../../core/learn/format'
import type { Given } from '../../core/learn/turn'
import { patchSettings } from '../../core/actions'
import { addPlan } from '../../core/plan/actions'
import { initialState, store } from '../../core/store'
import { dayKey } from '../../core/time'
import { ui } from '../state'
import { study } from './play'

const begin = (body: string) => saveSet(readSet(`# Test\nFach: AC\n\n## A\n\n${body}`).set).set
const CHOICE = '### Wahl #aaaa\nWas ist sauer?\n+ Essig\n- Seife'
const CALC = '### Rechnen #bbbb\n<a> mal 2?\na = 3 | 3\n= a * 2\nProbe: a = 2 -> 4'
const EXPLAIN = '### Erklären #cccc\nWarum?\n- Erstens\n- Zweitens'
const picks = (right: boolean): Given => {
  const { play } = ui.get().study!.turn!
  return { type: 'pick', picks: play.type === 'pick' ? play.options.flatMap((o, i) => (o.right === right ? [i] : [])) : [] }
}
const give = (given: Given) => study.give(ui.get().study!.turn!, given)
const reviews = (id: string) => store.get().reviews[id] ?? {}

beforeEach(() => {
  store.set({ ...initialState(), ready: true })
  ui.set({ study: null })
})

describe('playing a round', () => {
  it('keeps the first answer of each exercise, not the repeats', () => {
    const set = begin(CHOICE)
    expect(study.start([set.id], 'learn')).toBe(true)
    give(picks(false))
    study.check()
    expect(reviews(set.id).aaaa).toMatchObject({ reps: 1, hits: 0, lapses: 1 })
    study.next()
    give(picks(true))
    study.check()
    expect(reviews(set.id).aaaa).toMatchObject({ reps: 1, hits: 0 })
    study.next()
    expect(ui.get().study!.stage).toBe('end')
  })

  it('takes back a miss', () => {
    const set = begin(CALC)
    study.start([set.id], 'learn')
    give({ type: 'calc', text: '7' })
    study.check()
    expect(reviews(set.id).bbbb.hits).toBe(0)
    study.overrule()
    expect(reviews(set.id).bbbb).toMatchObject({ reps: 1, hits: 1, lapses: 0 })
  })

  it('keeps a trial exam only when it is over, explanations later', () => {
    const set = begin([CHOICE, CALC, EXPLAIN].join('\n\n'))
    study.start([set.id], 'test')
    while (ui.get().study!.stage !== 'end') {
      expect(reviews(set.id)).toEqual({})
      const { type } = ui.get().study!.turn!.play
      give(type === 'pick' ? picks(true) : type === 'calc' ? { type: 'calc', text: '6' } : { type: 'explain', text: 'Darum', had: [false, false] })
      study.check()
    }
    expect(Object.keys(reviews(set.id)).sort()).toEqual(['aaaa', 'bbbb'])
    const at = ui.get().study!.trail.findIndex((step) => step.given.type === 'explain')
    study.points(at, [true, false])
    study.close()
    expect(ui.get().study).toBeNull()
    expect(reviews(set.id).cccc).toMatchObject({ reps: 1, hits: 0 })
  })

  it('does not take an answer that comes after its question is gone', () => {
    const set = begin([CALC, EXPLAIN].join('\n\n'))
    study.start([set.id], 'test')
    const late = ui.get().study!.turn!
    study.pass()
    const { given } = ui.get().study!
    study.give(late, { type: 'explain', text: '', had: [] })
    expect(ui.get().study!.given).toEqual(given)
  })

  it('has nothing to start without weak ones', () => {
    const set = begin(CHOICE)
    expect(study.start([set.id], 'weak')).toBe(false)
    expect(ui.get().study).toBeNull()
  })
})

describe('a finished round and the plan', () => {
  const NOW = new Date(2027, 0, 12, 16).getTime()
  const today = dayKey(NOW)
  const plan = () => Object.values(store.get().plan)
  const play = (minutes: number) => {
    study.give(ui.get().study!.turn!, picks(true))
    vi.setSystemTime(Date.now() + minutes * 60_000)
    study.check()
    study.next()
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    patchSettings({ language: 'de' })
  })
  afterEach(() => void vi.useRealTimers())

  it('ticks the block it belongs to and cheers when the page is closed', () => {
    const set = begin(CHOICE)
    const block = addPlan({ title: 'AC üben', day: today, kind: 'study' })
    addPlan({ title: 'AC lernen', day: today })
    study.start([set.id], 'learn', block.id)
    expect(store.get().plan[block.id].doneAt).toBeNull()
    play(3)
    expect(store.get().plan[block.id].doneAt).toBe(NOW + 180_000)
    expect(ui.get().study).toMatchObject({ stage: 'end', ticked: 'AC üben' })
    expect(plan().filter((i) => i.doneAt !== null)).toHaveLength(1)
    expect(study.close()).toBeNull()
  })

  it('writes down what was not planned, with the minutes of all rounds, and cheers once', () => {
    const set = begin(CHOICE)
    study.start([set.id], 'learn')
    play(4)
    expect(plan()).toEqual([expect.objectContaining({ title: 'AC lernen', day: today, kind: 'study', by: 'auto', minutes: 4, doneAt: NOW + 240_000 })])
    expect(ui.get().study).toMatchObject({ ticked: null })
    expect(study.close()).toEqual({ days: 1, milestone: null, late: false })
    study.start([set.id], 'learn')
    play(0)
    expect(plan()).toEqual([expect.objectContaining({ minutes: 5 })])
    expect(study.close()).toBeNull()
  })

  it('leaves the plan alone when a round is given up', () => {
    const set = begin([CHOICE, CALC].join('\n\n'))
    const block = addPlan({ title: 'AC lernen', day: today, kind: 'study' })
    study.start([set.id], 'learn', block.id)
    study.pass()
    expect(study.close()).toBeNull()
    expect(plan().every((i) => i.doneAt === null)).toBe(true)
  })
})
