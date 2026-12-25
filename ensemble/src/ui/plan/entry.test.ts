import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inbox, itemsOn } from '../../core/plan/view'
import { initialState, store } from '../../core/store'
import { addEntries, readEntry, undoEntries } from './entry'

const today = '2026-12-28'
const now = new Date(2026, 11, 28, 10, 0).getTime()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  store.set(initialState(), true)
})
afterEach(() => void vi.useRealTimers())

const titles = (day: string) => itemsOn(store.get(), day).map((i) => i.title)

describe('writing something down', () => {
  it('puts it on the day it names, and a named time is a promise', () => {
    addEntries('Zahnarzt Do 15 Uhr', 'de', [], today)
    expect(itemsOn(store.get(), '2026-12-31')).toMatchObject([{ title: 'Zahnarzt', day: '2026-12-31', time: '15:00', part: null, fixed: true, by: 'me' }])
  })

  it('without a day it belongs to the day on screen, or to the inbox', () => {
    addEntries('Oma anrufen', 'de', [], '2026-12-30')
    addEntries('Fahrrad putzen abends', 'de', [], null)
    expect(titles('2026-12-30')).toEqual(['Oma anrufen'])
    expect(inbox(store.get())).toMatchObject([{ title: 'Fahrrad putzen', day: null, part: 'evening', fixed: false }])
  })

  it('leaves in the title what was tapped away', () => {
    addEntries('Zahnarzt Do 15 Uhr', 'de', ['time'], today)
    expect(itemsOn(store.get(), '2026-12-31')).toMatchObject([{ title: 'Zahnarzt 15 Uhr', time: null, fixed: false }])
  })

  it('takes a test for a test only where it has a day of its own or stands on a later page', () => {
    addEntries('Mathe-Test', 'de', [], today)
    addEntries('Physik-Test', 'de', [], '2026-12-31')
    addEntries('Englisch Schularbeit am Mittwoch', 'de', [], today)
    expect(Object.values(store.get().plan).map((i) => [i.title, i.day, i.kind])).toEqual([['Mathe-Test', today, 'todo'], ['Physik-Test', '2026-12-31', 'test'], ['Englisch Schularbeit', '2026-12-30', 'test']])
  })

  it('makes one series of what comes back every week', () => {
    addEntries('jeden Montag ab 11.1. Training 18 Uhr bis 24.6.', 'de', [], today)
    expect(Object.values(store.get().plan)).toEqual([])
    expect(Object.values(store.get().series)).toMatchObject([{ title: 'Training', days: [1], from: '2027-01-11', until: '2027-06-24', time: '18:00', fixed: true }])
  })

  it('makes an entry of every line, in their order', () => {
    const added = addEntries('- Gym abends\n- Oma anrufen morgen\n\n- Zimmer aufräumen', 'de', ['part'], today)
    expect(added.items.map((i) => i.title)).toEqual(['Gym', 'Oma anrufen', 'Zimmer aufräumen'])
    expect(titles(today)).toEqual(['Gym', 'Zimmer aufräumen'])
    expect(titles('2026-12-29')).toEqual(['Oma anrufen'])
  })

  it('knows a test in a list by the later page it is written on', () => {
    addEntries('Mathe-Test\nGym', 'de', [], '2026-12-31')
    expect(Object.values(store.get().plan).map((i) => i.kind)).toEqual(['test', 'todo'])
  })

  it('does nothing with nothing', () => {
    expect(addEntries('  \n ', 'de', [], today)).toEqual({ items: [], series: [] })
    expect(store.get().dirty).toEqual([])
  })

  it('can take it back', () => {
    undoEntries(addEntries('Zahnarzt Do 15 Uhr', 'de', [], today))
    undoEntries(addEntries('jeden Montag Training', 'de', [], today))
    expect(titles('2026-12-31')).toEqual([])
    expect(titles('2027-01-04')).toEqual([])
    expect(titles(today)).toEqual([])
  })
})

describe('reading along while typing', () => {
  it('understands one line at once', () => {
    expect(readEntry('Zahnarzt Do 15 Uhr', now, 'de', [], today)).toMatchObject({ lines: 1, entry: { title: 'Zahnarzt', day: '2026-12-31' } })
  })

  it('only counts several lines', () => {
    expect(readEntry('Gym\nOma', now, 'de', [], today)).toEqual({ lines: 2, entry: null, more: false })
    expect(readEntry('  ', now, 'de', [], today)).toEqual({ lines: 0, entry: null, more: false })
  })

  it('sees when one of the lines is something for Claude', () => {
    expect(readEntry('Gym zweimal die Woche', now, 'de', [], today).more).toBe(true)
    expect(readEntry('Oma anrufen\nGym zweimal die Woche', now, 'de', [], today)).toEqual({ lines: 2, entry: null, more: true })
  })
})
