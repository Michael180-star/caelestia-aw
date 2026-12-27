import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchSettings } from '../../core/actions'
import { addPlan, markDays, putPlan } from '../../core/plan/actions'
import { newItem } from '../../core/plan/edit'
import { initialState, store } from '../../core/store'
import type { DayResult } from '../../core/types'
import { cheerFor, tick } from './cheer'

const at = (day: number, hour = 18) => new Date(2026, 11, day, hour).getTime()
const today = '2026-12-28'
const before = (...results: DayResult[]) => markDays(Object.fromEntries(results.map((r, i) => [`2026-12-${28 - results.length + i}`, r])))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(28))
  store.set(initialState(), true)
})
afterEach(() => void vi.useRealTimers())

describe('ticking', () => {
  it('cheers with the last tick of the day and not before', () => {
    const [a, b] = [addPlan({ title: 'Gym', day: today }), addPlan({ title: 'Oma', day: today })]
    expect(tick(a.id, true)).toBeNull()
    expect(store.get().plan[a.id].doneAt).toBe(at(28))
    expect(tick(b.id, true)).toEqual({ days: 1, milestone: null, late: false })
  })

  it('cheers once a day, however often something is ticked again', () => {
    const { id } = addPlan({ title: 'Gym', day: today })
    expect(tick(id, true)).not.toBeNull()
    expect(tick(id, false)).toBeNull()
    expect(tick(id, true)).toBeNull()
    vi.setSystemTime(at(29))
    expect(tick(addPlan({ title: 'Oma', day: '2026-12-29' }).id, true)).toEqual({ days: 2, milestone: null, late: false })
  })

  it('names a milestone reached for the first time and puts its outfit on', () => {
    before('kept', 'kept')
    patchSettings({ outfit: 0 })
    expect(tick(addPlan({ title: 'Gym', day: today }).id, true)).toEqual({ days: 3, milestone: 3, late: false })
    expect(store.get().settings.outfit).toBeNull()
  })

  it('does not hand out the same milestone twice', () => {
    before('kept', 'kept', 'kept', 'missed', 'kept', 'kept')
    patchSettings({ outfit: 0 })
    expect(tick(addPlan({ title: 'Gym', day: today }).id, true)).toEqual({ days: 3, milestone: null, late: false })
    expect(store.get().settings.outfit).toBe(0)
  })

  it('cheers for something done that nobody had planned', () => {
    before('kept')
    const done = { ...newItem({ title: 'AC lernen', day: today, kind: 'study' }, at(28)), doneAt: at(28) }
    expect(cheerFor(() => putPlan([done]))).toEqual({ days: 2, milestone: null, late: false })
    expect(cheerFor(() => putPlan([{ ...done, minutes: 20, updatedAt: at(28) + 1 }]))).toBeNull()
  })

  it('says when yesterday was caught up in time', () => {
    markDays({ '2026-12-25': 'kept', '2026-12-26': 'kept' })
    const { id } = addPlan({ title: 'Zimmer', day: '2026-12-27' })
    vi.setSystemTime(at(28, 9))
    expect(tick(id, true)).toEqual({ days: 3, milestone: 3, late: true })
    const late = addPlan({ title: 'Müll', day: '2026-12-26' })
    expect(tick(late.id, true)).toBeNull()
  })
})
