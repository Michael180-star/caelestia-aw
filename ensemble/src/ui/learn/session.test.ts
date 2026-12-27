import { describe, expect, it } from 'vitest'
import { readSet } from '../../core/learn/format'
import type { StudySet } from '../../core/learn/types'
import type { Given, Play } from '../../core/learn/turn'
import { initialState, type State } from '../../core/store'
import { begin, check, gradeOf, inARow, missedOf, next, openSteps, overrule, pass, scoreOf, settle, topicsOf, turnOver, type Session } from './session'

const NOW = new Date(2026, 0, 12, 16).getTime()

function world(body: string): State {
  const { set, problems } = readSet(`# Test\nFach: AC\n\n## A\n\n${body}`)
  if (problems.length) throw new Error(problems[0].text)
  const own: StudySet = { ...set, id: 'l1', subject: 'f1', tasks: set.tasks.map((t, i) => ({ ...t, id: `t${i}` })), createdAt: 1, updatedAt: 1 }
  return { ...initialState(), subjects: { f1: { id: 'f1', name: 'AC', createdAt: 1, updatedAt: 1 } }, sets: { l1: own } }
}
const CHOICE = '### Wahl\nWas ist sauer?\n+ Essig\n- Seife'
const CALC = '### Rechnen\n<a> mal 2?\na = 1..9\n= a * 2\nProbe: a = 2 -> 4'
const CARD = '### Karte\nWas ist das?\n= Eine sehr lange Antwort, die niemand tippen will'
const EXPLAIN = '### Erklären\nWarum?\n- Erstens\n- Zweitens'
const ORDER = '### Reihenfolge\nOrdne.\n1. eins\n2. zwei\n3. drei\n4. vier'

const start = (s: State, mode: 'learn' | 'weak' | 'test' = 'learn') => begin(s, { sets: ['l1'], mode, exam: null, now: NOW, seed: 4 })!
const give = (x: Session, given: Given): Session => ({ ...x, given })
const right = (play: Play): Given => {
  if (play.type === 'pick') return { type: 'pick', picks: play.options.flatMap((o, i) => (o.right ? [i] : [])) }
  if (play.type === 'calc') return { type: 'calc', text: String(play.wanted) }
  if (play.type === 'order') return { type: 'order', order: play.wanted }
  throw new Error(play.type)
}
const wrong = (play: Play): Given => {
  if (play.type === 'pick') return { type: 'pick', picks: play.options.flatMap((o, i) => (o.right ? [] : [i])) }
  if (play.type === 'calc') return { type: 'calc', text: String(play.wanted + 1000) }
  if (play.type === 'order') return { type: 'order', order: [play.wanted[1], play.wanted[0], ...play.wanted.slice(2)] }
  throw new Error(play.type)
}

describe('learning', () => {
  it('has nothing to begin with an empty set', () => {
    const s = world(CHOICE)
    expect(begin({ ...s, sets: { l1: { ...s.sets.l1, tasks: [] } } }, { sets: ['l1'], mode: 'learn', exam: null, now: NOW, seed: 1 })).toBeNull()
  })

  it('tells at once, repeats what was wrong and then ends', () => {
    const s = world(CHOICE)
    let x = start(s)
    expect(x.stage).toBe('ask')
    x = check(give(x, wrong(x.turn!.play)), s)
    expect(x).toMatchObject({ stage: 'told', told: { right: false } })
    expect(gradeOf(x.round.answers[0])).toBe(1)
    x = next(x, s, NOW + 5000)
    expect(x).toMatchObject({ stage: 'ask', told: null })
    x = check(give(x, right(x.turn!.play)), s)
    expect(x.told?.right).toBe(true)
    expect(x.round.answers[1].again).toBe(true)
    x = next(x, s, NOW + 9000)
    expect(x).toMatchObject({ stage: 'end', turn: null, endedAt: NOW + 9000 })
    expect(missedOf(x).map((m) => m.turn.ex.id)).toEqual(['t0'])
  })

  it('counts a hint as nearly right', () => {
    const s = world(CHOICE)
    const x = start(s)
    const told = check({ ...give(x, right(x.turn!.play)), helped: true }, s)
    expect(told.told).toMatchObject({ right: true, soft: true })
    expect(gradeOf(told.round.answers[0])).toBe(2)
  })

  it('asks again for a number it cannot read', () => {
    const s = world(CALC)
    const x = check(give(start(s), { type: 'calc', text: 'viel' }), s)
    expect(x).toMatchObject({ stage: 'ask', unclear: true })
    expect(x.round.answers).toHaveLength(0)
    const fine = check(give(x, right(x.turn!.play)), s)
    expect(fine).toMatchObject({ stage: 'told', unclear: false })
  })

  it('lets one pass without knowing', () => {
    const s = world(CALC)
    expect(pass(start(s), s)).toMatchObject({ stage: 'told', told: { right: false } })
  })

  it('turns a card over and goes on with the own rating', () => {
    const s = world(CARD)
    let x = check(start(s), s)
    expect(x.stage).toBe('compare')
    x = settle(give(x, { type: 'flip', rate: 1 }), s, NOW)
    expect(x.stage).toBe('ask')
    expect(x.round.answers[0]).toMatchObject({ right: false })
    x = settle(give(check(x, s), { type: 'flip', rate: 3 }), s, NOW)
    expect(x.stage).toBe('end')
  })

  it('turns a card over instead of typing its answer', () => {
    const s = world('### Karte\nWas ist das?\n= Essig')
    s.reviews = { l1: { t0: { s: 9, d: 4, last: NOW - 12 * 864e5, reps: 4, lapses: 0, hits: 4 } } }
    let x = start(s)
    expect(x.turn?.play).toEqual({ type: 'write', wanted: ['Essig'] })
    x = turnOver(x)
    expect(x).toMatchObject({ stage: 'compare', turn: { play: { type: 'flip', answer: 'Essig' } }, given: { type: 'flip', rate: null } })
    x = settle(give(x, { type: 'flip', rate: 3 }), s, NOW)
    expect(gradeOf(x.round.answers[0])).toBe(3)
    expect(turnOver(start(world(CHOICE)))).toMatchObject({ stage: 'ask', turn: { play: { type: 'pick' } } })
    expect(turnOver(start(s, 'test')).stage).toBe('ask')
  })

  it('compares an explanation with the points', () => {
    const s = world(EXPLAIN)
    let x = check(give(start(s), { type: 'explain', text: 'Weil', had: [false, false] }), s)
    expect(x.stage).toBe('compare')
    x = settle(give(x, { type: 'explain', text: 'Weil', had: [true, true] }), s, NOW)
    expect(x.stage).toBe('end')
    expect(x.round.answers[0]).toMatchObject({ right: true })
  })

  it('can be overruled, then nothing comes back', () => {
    const s = world(CALC)
    const x = start(s)
    const told = overrule(check(give(x, wrong(x.turn!.play)), s))
    expect(told.told).toMatchObject({ right: true })
    expect(next(told, s, NOW).stage).toBe('end')
    expect(missedOf(told)).toEqual([])
  })

  it('counts what is right in a row', () => {
    const s = world([CHOICE, CALC, ORDER].join('\n\n'))
    let x = start(s)
    for (let i = 0; i < 3; i++) {
      x = check(give(x, right(x.turn!.play)), s)
      expect(inARow(x)).toBe(i + 1)
      x = next(x, s, NOW)
    }
  })

  it('leaves out what vanished meanwhile', () => {
    const s = world([CHOICE, CALC, ORDER].join('\n\n'))
    const x = start(s)
    const other = { ...s, sets: { l1: { ...s.sets.l1, tasks: s.sets.l1.tasks.filter((t) => t.id === x.turn!.ex.id) } } }
    expect(next(check(give(x, right(x.turn!.play)), other), other, NOW).stage).toBe('end')
  })
})

describe('a trial exam', () => {
  const all = [CHOICE, CALC, ORDER, EXPLAIN].join('\n\n')

  it('says nothing until the end', () => {
    const s = world(all)
    let x = start(s, 'test')
    while (x.stage !== 'end') {
      const { play } = x.turn!
      expect(x.stage).toBe('ask')
      x = check(play.type === 'explain' ? give(x, { type: 'explain', text: 'Darum', had: [false, false] }) : give(x, play.type === 'order' ? wrong(play) : right(play)), s, NOW + 60_000)
    }
    expect(x.round.slots).toHaveLength(4)
    expect(x.endedAt).toBe(NOW + 60_000)
    expect(scoreOf(x)).toEqual({ points: 1 + 2 + 1, total: 1 + 2 + 2 + 2 })
    expect(openSteps(x)).toHaveLength(1)
    expect(topicsOf(x)).toEqual([{ topic: 'A', points: 4, total: 7 }])
    const i = x.trail.findIndex((step) => step.given.type === 'explain')
    const graded = { ...x, trail: x.trail.map((step, at) => (at === i ? { ...step, given: { type: 'explain' as const, text: 'Darum', had: [true, true] } } : step)) }
    expect(scoreOf(graded)).toEqual({ points: 6, total: 7 })
    expect(openSteps(graded)).toEqual([])
  })

  it('takes an unreadable number as wrong', () => {
    const s = world(CALC)
    const x = check(give(start(s, 'test'), { type: 'calc', text: 'viel' }), s, NOW)
    expect(x.stage).toBe('end')
    expect(scoreOf(x)).toEqual({ points: 0, total: 2 })
    expect(openSteps(x)).toEqual([])
  })

  it('gives nothing for an explanation left empty', () => {
    const s = world(EXPLAIN)
    const x = check(give(start(s, 'test'), { type: 'explain', text: ' ', had: [false, false] }), s, NOW)
    expect(scoreOf(x)).toEqual({ points: 0, total: 2 })
    expect(openSteps(x)).toEqual([])
  })
})
