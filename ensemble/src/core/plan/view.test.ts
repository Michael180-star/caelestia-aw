import { describe, expect, it } from 'vitest'
import { feed, item, lesson, planState, series } from './testkit'
import { eventsOn, examsBetween, holidayOn, inbox, itemsOn, overdue, progressOn, rowsOn, schoolOn } from './view'

const MON = '2026-12-28'
const WED = '2026-12-30'
const titles = (list: { title: string }[]) => list.map((i) => i.title)

describe('items of a day', () => {
  it('series fill their weekdays until they are touched', () => {
    const training = series({ id: 'tr', title: 'Training', days: [1, 3] })
    const moved = item({ id: `tr@${WED}`, series: 'tr', title: 'Training', day: '2026-12-31' })
    const gone = item({ id: 'tr@2027-01-04', series: 'tr', title: 'Training', day: '2027-01-04', deletedAt: 5 })
    const s = planState({ series: [training], items: [moved, gone] })
    expect(titles(itemsOn(s, MON))).toEqual(['Training'])
    expect(itemsOn(s, WED)).toEqual([])
    expect(titles(itemsOn(s, '2026-12-31'))).toEqual(['Training'])
    expect(itemsOn(s, '2027-01-04')).toEqual([])
    expect(itemsOn(s, '2025-12-29')).toEqual([])
  })

  it('counts only what can be ticked', () => {
    const s = planState({ items: [item({ title: 'A', day: MON, doneAt: 1 }), item({ title: 'B', day: MON }), item({ title: 'Mathe-Test', day: MON, kind: 'test' }), item({ title: 'C', day: MON, deletedAt: 1 })] })
    expect(progressOn(s, MON)).toEqual({ done: 1, total: 2 })
    expect(progressOn(s, WED)).toEqual({ done: 0, total: 0 })
  })

  it('the inbox holds open thoughts without a day, newest first', () => {
    const s = planState({ items: [item({ title: 'alt' }), item({ title: 'neu' }), item({ title: 'weg', deletedAt: 1 }), item({ title: 'mit Tag', day: MON })] })
    expect(titles(inbox(s))).toEqual(['neu', 'alt'])
  })
})

describe('overdue', () => {
  const at = (text: string) => new Date(text).getTime()

  it('shows what stayed open, oldest first, without tests and done things', () => {
    const s = planState({ items: [item({ title: 'gestern', day: MON }), item({ title: 'älter', day: '2026-12-20' }), item({ title: 'erledigt', day: MON, doneAt: 1 }), item({ title: 'Test', day: MON, kind: 'test' }), item({ title: 'heute', day: '2026-12-29' })] })
    expect(titles(overdue(s, at('2026-12-29T15:00:00')))).toEqual(['älter', 'gestern'])
  })

  it('an untouched series entry can be caught up until noon, then it is gone', () => {
    const s = planState({ series: [series({ title: 'Training', days: [1] })] })
    expect(titles(overdue(s, at('2026-12-29T09:00:00')))).toEqual(['Training'])
    expect(overdue(s, at('2026-12-29T12:00:00'))).toEqual([])
    expect(overdue(s, at('2026-12-28T09:00:00'))).toEqual([])
  })
})

describe('school', () => {
  it('a cancelled first lesson shortens the block', () => {
    const s = planState({ feeds: [feed([lesson(MON, '07:50', '08:40', 'M', { state: 'cancelled' }), lesson(MON, '08:45', '09:35', 'E'), lesson(MON, '09:45', '10:35', 'D')])] })
    expect(schoolOn(s, MON)).toMatchObject({ from: '08:45', to: '10:35' })
    expect(titles(schoolOn(s, MON)!.lessons)).toEqual(['E', 'D'])
    expect(titles(schoolOn(s, MON)!.off)).toEqual(['M'])
  })

  it('a day with everything cancelled is free, a day without lessons has no school', () => {
    const s = planState({ feeds: [feed([lesson(MON, '07:50', '08:40', 'M', { state: 'cancelled' })])] })
    expect(schoolOn(s, MON)).toMatchObject({ from: '', to: '', lessons: [] })
    expect(schoolOn(s, WED)).toBeNull()
  })

  it('a feed that was switched off no longer counts', () => {
    expect(schoolOn(planState({ feeds: [feed([lesson(MON, '07:50', '08:40', 'M')], { off: true })] }), MON)).toBeNull()
  })

  it('knows holidays', () => {
    const s = planState({ feeds: [feed([], { holidays: [{ name: 'Weihnachtsferien', from: '2026-12-24', to: '2027-01-06' }] })] })
    expect(holidayOn(s, '2027-01-06')).toBe('Weihnachtsferien')
    expect(holidayOn(s, '2027-01-07')).toBeNull()
  })
})

describe('tests', () => {
  const math = lesson(WED, '09:45', '10:35', 'Mathematik', { id: 'exam-7', kind: 'exam', note: 'Schularbeit' })

  it('come from school, from a calendar and from own entries, in order', () => {
    const s = planState({ feeds: [feed([math])], items: [item({ id: 'own', title: 'Englisch-Test', day: MON, kind: 'test' })] })
    expect(examsBetween(s, MON, WED)).toEqual([
      { id: 'own', ids: ['own'], day: MON, title: 'Englisch-Test', subject: 'Englisch', from: '', big: false, item: 'own' },
      { id: 'exam-7', ids: ['exam-7'], day: WED, title: 'Mathematik', note: 'Schularbeit', subject: 'Mathematik', from: '09:45', big: true },
    ])
    expect(examsBetween(s, '2026-12-29', WED)).toHaveLength(1)
  })

  it('the same test known twice counts once', () => {
    const s = planState({ feeds: [feed([math])], items: [item({ id: 'own', title: 'Mathe-Test', day: WED, kind: 'test' })] })
    expect(examsBetween(s, MON, WED)).toMatchObject([{ id: 'exam-7', ids: ['exam-7', 'own'], big: true, item: 'own' }])
  })

  it('a cancelled one is gone', () => {
    expect(examsBetween(planState({ feeds: [feed([{ ...math, state: 'cancelled' }])] }), MON, WED)).toEqual([])
  })
})

describe('rows of a day', () => {
  it('stand in the order of the day', () => {
    const s = planState({
      feeds: [
        feed([lesson(MON, '07:50', '08:40', 'M'), lesson(MON, '08:45', '09:35', 'E'), lesson(MON, '08:45', '09:35', 'Englisch', { id: 'ex', kind: 'exam', note: 'Test' })]),
        feed([lesson(MON, '', '', 'Omas Geburtstag', { kind: 'event' }), lesson(MON, '17:00', '18:00', 'Elternabend', { kind: 'event' })], { id: 'calendar' }),
      ],
      items: [item({ title: 'Irgendwann' }), item({ title: 'Ohne Zeit', day: MON }), item({ title: 'Gym', day: MON, part: 'evening' }), item({ title: 'Lernen', day: MON, part: 'afternoon' }), item({ title: 'Zahnarzt', day: MON, time: '15:00' }), item({ title: 'Müll', day: MON, part: 'morning' })],
    })
    const name = (r: ReturnType<typeof rowsOn>[number]) => (r.type === 'school' ? 'Schule' : r.type === 'exam' ? `Test ${r.exam.subject}` : r.type === 'event' ? r.event.title : r.item.title)
    expect(rowsOn(s, MON).map(name)).toEqual(['Omas Geburtstag', 'Schule', 'Müll', 'Test Englisch', 'Lernen', 'Zahnarzt', 'Elternabend', 'Gym', 'Ohne Zeit'])
    expect(titles(eventsOn(s, MON))).toEqual(['Omas Geburtstag', 'Elternabend'])
  })

  it('an own test is one row, not also an entry', () => {
    const s = planState({ items: [item({ title: 'Mathe-Test', day: MON, kind: 'test' })] })
    expect(rowsOn(s, MON).map((r) => r.type)).toEqual(['exam'])
  })
})
