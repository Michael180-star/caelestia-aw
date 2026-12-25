import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialState, store } from '../store'
import { allDocKeys, applyDoc, buildDoc, paths } from '../sync/docs'
import type { PlanItem, Settings } from '../types'
import { addPlan, addSeries, endSeries, findPlan, markDays, movePlan, patchPlan, removePlan, restorePlan, setFeed, tickPlan } from './actions'

const at = (text: string) => new Date(text).getTime()
const NOW = at('2026-12-28T15:00:00')
const plan = () => store.get().plan
const only = (id: string) => plan()[id]

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  store.set({ ...initialState(), deviceId: 'pc' }, true)
})
afterEach(() => void vi.useRealTimers())

function onOtherDevice<T>(run: () => T): { result: T; docs: Record<string, string> } {
  const here = store.get()
  const result = run()
  const there = store.get()
  const docs = Object.fromEntries(there.dirty.map((path) => [path, buildDoc(path, there)!]))
  store.set(here, true)
  return { result, docs }
}

function receive(docs: Record<string, string>) {
  for (const [path, content] of Object.entries(docs)) store.set((s) => applyDoc(path, content, s))
}

describe('plan items', () => {
  it('a new item starts in the inbox and marks its month dirty', () => {
    const item = addPlan({ title: 'Zimmer streichen' })
    expect(only(item.id)).toMatchObject({ title: 'Zimmer streichen', day: null, part: null, time: null, minutes: null, kind: 'todo', fixed: false, by: 'me', doneAt: null })
    expect(store.get().dirty).toEqual(['/plan/2026-12.json'])
    expect(allDocKeys(store.get())).toContain('/plan/2026-12.json')
  })

  it('a given time makes an item fixed', () => {
    expect(addPlan({ title: 'Zahnarzt', day: '2026-12-29', time: '15:00' }).fixed).toBe(true)
    expect(addPlan({ title: 'Gym', day: '2026-12-29', time: '18:00', fixed: false }).fixed).toBe(false)
  })

  it('ticking an item without a day puts it on today', () => {
    const item = addPlan({ title: 'Oma anrufen' })
    tickPlan(item.id, true)
    expect(only(item.id)).toMatchObject({ day: '2026-12-28', doneAt: NOW, tickAt: NOW })
    tickPlan(item.id, false)
    expect(only(item.id)).toMatchObject({ day: '2026-12-28', doneAt: null })
  })

  it('a study block moved by hand is mine from then on, a ticked one stays as it was', () => {
    const block = { ...addPlan({ title: 'Mathe: Üben', day: '2026-12-28', kind: 'study', by: 'auto' }) }
    tickPlan(block.id, true)
    expect(only(block.id).by).toBe('auto')
    patchPlan(block.id, { note: 'Seite 12' })
    expect(only(block.id).by).toBe('auto')
    movePlan(block.id, '2026-12-29')
    expect(only(block.id).by).toBe('me')
    const other = addPlan({ title: 'Mathe: Üben', day: '2026-12-28', kind: 'study', by: 'auto' })
    patchPlan(other.id, { part: 'evening', by: 'claude' })
    expect(only(other.id).by).toBe('claude')
  })

  it('moving something overdue remembers the missed day, replanning in time does not', () => {
    const late = addPlan({ title: 'Mathe', day: '2026-12-27' })
    movePlan(late.id, '2026-12-28')
    expect(only(late.id)).toMatchObject({ day: '2026-12-28', slips: ['2026-12-27'] })
    const today = addPlan({ title: 'Gym', day: '2026-12-28' })
    movePlan(today.id, '2026-12-30', { part: 'evening' })
    expect(only(today.id)).toMatchObject({ day: '2026-12-30', part: 'evening' })
    expect(only(today.id).slips).toBeUndefined()
    const done = addPlan({ title: 'Bio', day: '2026-12-27' })
    tickPlan(done.id, true)
    movePlan(done.id, '2026-12-28')
    expect(only(done.id).slips).toBeUndefined()
  })

  it('a removed item comes back as a new one', () => {
    const item = addPlan({ title: 'Gym', day: '2026-12-28', minutes: 60 })
    removePlan(item.id)
    expect(only(item.id).deletedAt).toBe(NOW)
    const back = restorePlan(item)
    expect(back.id).not.toBe(item.id)
    expect(only(back.id)).toMatchObject({ title: 'Gym', day: '2026-12-28', minutes: 60 })
    expect(only(back.id).deletedAt).toBeUndefined()
  })
})

describe('series', () => {
  it('an occurrence becomes an item only when it is touched, with the same id on every device', () => {
    const series = addSeries({ title: 'Training', days: [1, 3], time: '18:00', minutes: 90 })
    const id = `${series.id}@2026-12-30`
    expect(plan()).toEqual({})
    expect(findPlan(id)).toMatchObject({ id, title: 'Training', day: '2026-12-30', time: '18:00', minutes: 90, series: series.id, doneAt: null })
    tickPlan(id, true)
    expect(only(id)).toMatchObject({ day: '2026-12-30', doneAt: NOW, createdAt: Date.parse('2026-12-30') })
    expect(findPlan(`${series.id}@2026-12-29`)).toBeNull()
    expect(findPlan(`${series.id}@2026-12-21`)).toBeNull()
  })

  it('two devices touching the same occurrence end up with one item', () => {
    const series = addSeries({ title: 'Training', days: [1, 3], time: '18:00' })
    const id = `${series.id}@2027-01-04`
    const phone = onOtherDevice(() => tickPlan(id, true))
    vi.setSystemTime(NOW + 1000)
    movePlan(id, '2027-01-05')
    receive(phone.docs)
    expect(Object.keys(plan())).toEqual([id])
    expect(only(id)).toMatchObject({ day: '2027-01-05', doneAt: NOW })
  })

  it('ending a series keeps what is behind and drops today and everything after', () => {
    const series = addSeries({ title: 'Training', days: [1, 3], from: '2026-12-01' })
    endSeries(series.id)
    expect(findPlan(`${series.id}@2026-12-23`)).not.toBeNull()
    expect(findPlan(`${series.id}@2026-12-28`)).toBeNull()
    expect(findPlan(`${series.id}@2026-12-30`)).toBeNull()
  })
})

describe('plan sync', () => {
  it('a tick made offline survives a later rename elsewhere', () => {
    const item = addPlan({ title: 'Mathe', day: '2026-12-28' })
    vi.setSystemTime(NOW + 1000)
    const phone = onOtherDevice(() => tickPlan(item.id, true))
    vi.setSystemTime(NOW + 5000)
    patchPlan(item.id, { title: 'Mathe Kapitel 3' })
    receive(phone.docs)
    expect(only(item.id)).toMatchObject({ title: 'Mathe Kapitel 3', doneAt: NOW + 1000 })
  })

  it('the later tick wins, also when it takes the tick away', () => {
    const item = addPlan({ title: 'Mathe', day: '2026-12-28' })
    vi.setSystemTime(NOW + 1000)
    const phone = onOtherDevice(() => tickPlan(item.id, true))
    vi.setSystemTime(NOW + 2000)
    tickPlan(item.id, true)
    vi.setSystemTime(NOW + 3000)
    tickPlan(item.id, false)
    receive(phone.docs)
    expect(only(item.id).doneAt).toBeNull()
  })

  it('missed days from both devices are kept', () => {
    const item = addPlan({ title: 'Mathe', day: '2026-12-26' })
    const phone = onOtherDevice(() => patchPlan(item.id, { slips: ['2026-12-25'] }))
    vi.setSystemTime(NOW + 1000)
    movePlan(item.id, '2026-12-29')
    receive(phone.docs)
    expect(only(item.id).slips).toEqual(['2026-12-25', '2026-12-26'])
  })

  it('both devices reach the same result in either order', () => {
    const item = addPlan({ title: 'Mathe', day: '2026-12-28' })
    vi.setSystemTime(NOW + 1000)
    const a = onOtherDevice(() => tickPlan(item.id, true))
    vi.setSystemTime(NOW + 2000)
    const b = onOtherDevice(() => patchPlan(item.id, { title: 'Mathe 2' }))
    const ab = onOtherDevice(() => (receive(a.docs), receive(b.docs), only(item.id))).result
    const ba = onOtherDevice(() => (receive(b.docs), receive(a.docs), only(item.id))).result
    expect(ab).toEqual(ba)
  })

  it('a kept day beats a missed one, whoever writes last', () => {
    markDays({ '2026-12-26': 'missed', '2026-12-27': 'kept' })
    receive({ [paths.streak]: JSON.stringify({ '2026-12-26': 'kept', '2026-12-27': 'missed', '2026-12-25': 'missed' }) })
    expect(store.get().streak).toEqual({ '2026-12-25': 'missed', '2026-12-26': 'kept', '2026-12-27': 'kept' })
  })

  it('writes the streak only when something changed', () => {
    markDays({ '2026-12-27': 'kept' })
    store.set({ dirty: [] })
    markDays({ '2026-12-27': 'kept' })
    markDays({ '2026-12-27': 'missed' })
    expect(store.get().dirty).toEqual([])
    expect(store.get().streak).toEqual({ '2026-12-27': 'kept' })
  })

  it('the freshest timetable wins', () => {
    const feed = (name: string, fetchedAt: number) => ({ id: 'untis' as const, name, events: [], holidays: [], fetchedAt })
    setFeed(feed('neu', NOW))
    expect(store.get().dirty).toContain(paths.feed('untis'))
    receive({ [paths.feed('untis')]: JSON.stringify(feed('alt', NOW - 1)) })
    expect(store.get().feeds.untis.name).toBe('neu')
    receive({ [paths.feed('untis')]: JSON.stringify(feed('neuer', NOW + 1)) })
    expect(store.get().feeds.untis.name).toBe('neuer')
  })

  it('an older device cannot switch off the plan reminder', () => {
    store.set((s) => ({ settings: { ...s.settings, onboarded: true, planRemindAt: '18:30' } }))
    const { notify, planRemindAt: _time, planStudy: _study, ...rest } = JSON.parse(buildDoc(paths.settings, store.get())!) as Settings
    const { plan: _plan, ...known } = notify
    receive({ [paths.settings]: JSON.stringify({ ...rest, notify: { ...known, done: false }, updatedAt: NOW + 1 }) })
    expect(store.get().settings).toMatchObject({ planRemindAt: '18:30', planStudy: true, notify: { plan: true, done: false } })
  })

  it('items live in the document of the month they were made in', () => {
    const december = addPlan({ title: 'A', day: '2027-01-04' })
    vi.setSystemTime(at('2027-01-02T10:00:00'))
    addPlan({ title: 'B' })
    const doc = JSON.parse(buildDoc('/plan/2026-12.json', store.get())!) as PlanItem[]
    expect(doc.map((i) => i.id)).toEqual([december.id])
    expect(allDocKeys(store.get()).filter((k) => k.startsWith('/plan/'))).toEqual(['/plan/2026-12.json', '/plan/2027-01.json'])
  })
})
