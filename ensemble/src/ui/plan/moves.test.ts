import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPlan, addSeries, findPlan, movePlan, tickPlan } from '../../core/plan/actions'
import { itemsOn } from '../../core/plan/view'
import { initialState, store } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { draftOf, drop, moveTo, saveDraft, stop, type Draft } from './moves'

const today = '2026-12-28'
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).getTime()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(28))
  store.set(initialState(), true)
})
afterEach(() => void vi.useRealTimers())

const on = (day: string) => itemsOn(store.get(), day).map((i) => i.title)
const edit = (item: PlanItem, patch: Partial<Draft>, scope: 'once' | 'always' = 'once') => saveDraft(item, { ...draftOf(item), ...patch }, scope)

describe('moving with a way back', () => {
  it('puts it back exactly as it was, missed days included', () => {
    const gym = addPlan({ title: 'Gym', day: '2026-12-27' })
    const undo = moveTo(gym.id, today)!
    expect(findPlan(gym.id)).toMatchObject({ day: today, slips: ['2026-12-27'] })
    vi.setSystemTime(at(28, 11))
    undo()
    expect(findPlan(gym.id)).toEqual({ ...gym, updatedAt: at(28, 11) })
  })

  it('moves one time of a weekly entry, and back', () => {
    const run = addSeries({ title: 'Laufen', days: [1] })
    const undo = moveTo(`${run.id}@${today}`, '2026-12-29')!
    expect([on(today), on('2026-12-29'), on('2027-01-04')]).toEqual([[], ['Laufen'], ['Laufen']])
    undo()
    expect([on(today), on('2026-12-29')]).toEqual([['Laufen'], []])
  })

  it('has no way back when nothing moved', () => {
    const gym = addPlan({ title: 'Gym', day: today })
    expect(moveTo(gym.id, today)).toBeNull()
    expect(moveTo('p-weg', today)).toBeNull()
  })
})

describe('deleting with a way back', () => {
  it('brings an entry back with all it had', () => {
    const gym = addPlan({ title: 'Gym', day: today, part: 'evening', minutes: 60, note: 'Beine' })
    const undo = drop(gym.id)!
    expect(on(today)).toEqual([])
    undo()
    expect(itemsOn(store.get(), today)).toMatchObject([{ title: 'Gym', part: 'evening', minutes: 60, note: 'Beine', doneAt: null }])
  })

  it('drops one time of a weekly entry only', () => {
    const run = addSeries({ title: 'Laufen', days: [1] })
    const undo = drop(`${run.id}@${today}`)!
    expect([on(today), on('2027-01-04')]).toEqual([[], ['Laufen']])
    undo()
    expect([on(today), on('2027-01-04')]).toEqual([['Laufen'], ['Laufen']])
  })

  it('ends a weekly entry and starts it again', () => {
    const run = addSeries({ title: 'Laufen', days: [1], until: '2027-03-01' })
    movePlan(`${run.id}@2027-01-04`, '2027-01-05')
    const undo = stop(run.id)!
    expect([on(today), on('2027-01-05'), on('2027-01-11')]).toEqual([[], [], []])
    undo()
    expect([on(today), on('2027-01-04'), on('2027-01-05'), on('2027-01-11'), on('2027-03-08')]).toEqual([['Laufen'], [], ['Laufen'], ['Laufen'], []])
  })
})

describe('saving the sheet', () => {
  it('changes only what was changed', () => {
    const gym = addPlan({ title: 'Gym', day: today, minutes: 60 })
    vi.setSystemTime(at(28, 11))
    edit(gym, {})
    expect(findPlan(gym.id)).toEqual(gym)
    edit(gym, { title: '  Gym mit Alex ', note: 'Beine' })
    expect(findPlan(gym.id)).toMatchObject({ title: 'Gym mit Alex', note: 'Beine', minutes: 60, day: today })
  })

  it('a time takes the place of the part of the day', () => {
    const gym = addPlan({ title: 'Gym', day: today, part: 'evening' })
    edit(gym, { time: '18:30' })
    expect(findPlan(gym.id)).toMatchObject({ time: '18:30', part: null })
  })

  it('keeps the old title when the field was emptied', () => {
    const gym = addPlan({ title: 'Gym', day: today })
    edit(gym, { title: ' ', minutes: 30 })
    expect(findPlan(gym.id)).toMatchObject({ title: 'Gym', minutes: 30 })
  })

  it('counts a missed day when it moves on', () => {
    const gym = addPlan({ title: 'Gym', day: '2026-12-27' })
    edit(gym, { day: today })
    expect(findPlan(gym.id)).toMatchObject({ day: today, slips: ['2026-12-27'] })
  })

  it('turns an entry into a weekly one', () => {
    const gym = addPlan({ title: 'Gym', day: '2026-12-29', part: 'evening' })
    edit(gym, { days: [2, 4] })
    expect([on('2026-12-29'), on('2026-12-31'), on('2027-01-05')]).toEqual([['Gym'], ['Gym'], ['Gym']])
    expect(Object.values(store.get().series)).toMatchObject([{ title: 'Gym', days: [2, 4], from: '2026-12-29', part: 'evening' }])
    expect(findPlan(gym.id)).toBeNull()
  })

  it('stays ticked when it becomes a weekly one', () => {
    const gym = addPlan({ title: 'Gym', day: today })
    tickPlan(gym.id, true)
    edit(findPlan(gym.id)!, { days: [1] })
    expect(itemsOn(store.get(), today)).toMatchObject([{ title: 'Gym', doneAt: at(28) }])
    expect(itemsOn(store.get(), '2027-01-04')).toMatchObject([{ title: 'Gym', doneAt: null }])
  })

  it('leaves nothing behind on a weekday it gave up', () => {
    const run = addSeries({ title: 'Laufen', days: [1] })
    tickPlan(`${run.id}@${today}`, true)
    tickPlan(`${run.id}@${today}`, false)
    movePlan(`${run.id}@2027-01-04`, '2027-01-06')
    edit(findPlan(`${run.id}@${today}`)!, { days: [2] }, 'always')
    expect([on(today), on('2026-12-29'), on('2027-01-04'), on('2027-01-05'), on('2027-01-06')]).toEqual([[], ['Laufen'], [], ['Laufen'], ['Laufen']])
  })

  it('changes one time, or all of them', () => {
    const run = addSeries({ title: 'Laufen', days: [1], time: '18:00' })
    const first = findPlan(`${run.id}@${today}`)!
    edit(first, { time: '19:00' })
    expect([findPlan(first.id)?.time, findPlan(`${run.id}@2027-01-04`)?.time]).toEqual(['19:00', '18:00'])
    edit(findPlan(`${run.id}@2027-01-04`)!, { title: 'Joggen', days: [1, 3] }, 'always')
    expect([on('2027-01-04'), on('2027-01-06')]).toEqual([['Joggen'], ['Joggen']])
  })

  it('takes along the times that already have a life of their own, but not the past or what was changed there', () => {
    const run = addSeries({ title: 'Laufen', days: [1], time: '18:00', from: '2026-12-01' })
    const [old, now, next] = ['2026-12-21', today, '2027-01-04'].map((day) => `${run.id}@${day}`)
    tickPlan(old, true)
    tickPlan(now, true)
    tickPlan(now, false)
    edit(findPlan(next)!, { time: '20:00' })
    edit(findPlan(now)!, { title: 'Joggen', time: '17:00' }, 'always')
    expect(findPlan(old)).toMatchObject({ title: 'Laufen', time: '18:00' })
    expect(findPlan(now)).toMatchObject({ title: 'Joggen', time: '17:00' })
    expect(findPlan(next)).toMatchObject({ title: 'Joggen', time: '20:00' })
  })
})
