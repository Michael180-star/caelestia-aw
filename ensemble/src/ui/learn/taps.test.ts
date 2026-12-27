import { describe, expect, it } from 'vitest'
import type { Given, Play } from '../../core/learn/turn'
import { clear, tap, usedBricks } from './taps'

const pick = (many: boolean): Play => ({ type: 'pick', many, options: ['a', 'b', 'c'].map((text) => ({ text, right: false })) })
const sort: Play = { type: 'sort', items: ['x', 'y', 'z'], groups: ['links', 'rechts'], wanted: [0, 0, 1] }
const pairs: Play = { type: 'pairs', left: ['a', 'b', 'c'], right: ['1', '2', '3'], wanted: [0, 1, 2] }
const order: Play = { type: 'order', steps: ['a', 'b', 'c'], wanted: [0, 1, 2] }
const gaps: Play = { type: 'gaps', wanted: [['p'], ['p']], bricks: ['p', 'q', 'p'] }

describe('tapping', () => {
  it('chooses one option or several', () => {
    const one: Given = { type: 'pick', picks: [0] }
    expect(tap(pick(false), one, 2)).toEqual({ type: 'pick', picks: [2] })
    expect(tap(pick(true), one, 2)).toEqual({ type: 'pick', picks: [0, 2] })
    expect(tap(pick(true), one, 0)).toEqual({ type: 'pick', picks: [] })
    expect(tap(pick(false), one, 7)).toEqual(one)
  })

  it('puts the next thing into a group', () => {
    let given: Given = { type: 'sort', to: [null, null, null] }
    given = tap(sort, given, 1)
    given = tap(sort, given, 0)
    expect(given).toEqual({ type: 'sort', to: [1, 0, null] })
    expect(tap(sort, given, 0, 0)).toEqual({ type: 'sort', to: [0, 0, null] })
    expect(clear(given, 1)).toEqual({ type: 'sort', to: [1, null, null] })
    expect(tap(sort, given, 2)).toEqual(given)
  })

  it('gives a partner away only once', () => {
    let given: Given = { type: 'pairs', to: [null, null, null] }
    given = tap(pairs, given, 2)
    expect(given).toEqual({ type: 'pairs', to: [2, null, null] })
    expect(tap(pairs, given, 2)).toEqual({ type: 'pairs', to: [null, 2, null] })
    expect(tap(pairs, { type: 'pairs', to: [0, 1, 2] }, 1)).toEqual({ type: 'pairs', to: [0, 1, 2] })
    expect(tap(pairs, { type: 'pairs', to: [0, 1, 2] }, 1, 0)).toEqual({ type: 'pairs', to: [1, null, 2] })
  })

  it('numbers steps one after the other', () => {
    let given: Given = { type: 'order', order: [] }
    given = tap(order, given, 1)
    given = tap(order, given, 2)
    expect(given).toEqual({ type: 'order', order: [1, 2] })
    expect(tap(order, given, 1)).toEqual({ type: 'order', order: [2] })
  })

  it('lays bricks and takes them back', () => {
    let given: Given = { type: 'gaps', texts: ['', ''] }
    given = tap(gaps, given, 1)
    expect(given).toEqual({ type: 'gaps', texts: ['q', ''] })
    expect(usedBricks(['p', 'q', 'p'], ['q', ''])).toEqual([false, true, false])
    given = tap(gaps, given, 0)
    expect(usedBricks(['p', 'q', 'p'], ['q', 'p'])).toEqual([true, true, false])
    expect(tap(gaps, given, 2)).toEqual(given)
    expect(tap(gaps, given, 1)).toEqual({ type: 'gaps', texts: ['', 'p'] })
    expect(clear(given, 1)).toEqual({ type: 'gaps', texts: ['q', ''] })
  })

  it('does nothing where there is nothing to tap', () => {
    const given: Given = { type: 'write', text: 'x' }
    expect(tap({ type: 'write', wanted: ['x'] }, given, 0)).toEqual(given)
  })
})
