import { beforeEach, describe, expect, it } from 'vitest'
import { saveSet } from '../../core/learn/actions'
import { readSet } from '../../core/learn/format'
import type { Given } from '../../core/learn/turn'
import { initialState, store } from '../../core/store'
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
