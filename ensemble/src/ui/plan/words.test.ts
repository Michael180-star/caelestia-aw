import { describe, expect, it } from 'vitest'
import { parseEntry } from '../../core/plan/parse'
import { feed, item, lesson, planState, series } from '../../core/plan/testkit'
import type { Streak } from '../../core/plan/streak'
import { rowsOn } from '../../core/plan/view'
import type { FeedEvent, Settings } from '../../core/types'
import { translate, type Key } from '../../i18n'
import { addedText, chipsOf, dayLabel, dayTitle, examLine, factsOf, gutters, lessonBlocks, markLabel, minutesLabel, onDay, overdueTitle, partLabel, repeatLabel, schoolWords, streakNext, streakWords, weekLine, weekTitle } from './words'

const today = '2026-12-28'
const now = new Date(2026, 11, 28, 10, 0).getTime()
const tr = (lang: Settings['language']) => (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars)
const de = tr('de')
const en = tr('en')

describe('naming days', () => {
  it.each([
    ['2026-12-28', 'Heute', 'Montag, 28. Dezember'],
    ['2026-12-29', 'Morgen', 'Dienstag, 29. Dezember'],
    ['2026-12-27', 'Gestern', 'Sonntag, 27. Dezember'],
    ['2026-12-31', 'Donnerstag', '31. Dezember'],
    ['2027-01-07', 'Donnerstag', '7. Jänner'],
    ['2027-12-24', 'Freitag', '24. Dezember 2027'],
  ])('%s is %s', (day, title, date) => {
    expect(dayTitle(day, today, de, 'de')).toEqual({ title, date })
  })

  it('names them in English too', () => {
    expect(dayTitle('2026-12-28', today, en, 'en')).toEqual({ title: 'Today', date: 'Monday, December 28' })
    expect(dayTitle('2026-12-31', today, en, 'en')).toEqual({ title: 'Thursday', date: 'December 31' })
    expect(dayLabel('2026-12-31', today, en, 'en')).toBe('Thu, 12/31')
  })

  it('has a short form for chips and messages', () => {
    expect(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31', '2027-01-07', '2027-12-24'].map((d) => dayLabel(d, today, de, 'de'))).toEqual(['Gestern', 'Heute', 'Morgen', 'Do, 31.12.', 'Do, 7.1.', 'Fr, 24.12.2027'])
  })

  it('names weeks by where they are', () => {
    expect(weekTitle('2026-12-31', today, de, 'de')).toEqual({ title: 'Diese Woche', date: '28. Dezember bis 3. Jänner' })
    expect(weekTitle('2027-01-04', today, de, 'de')).toEqual({ title: 'Nächste Woche', date: '4. bis 10. Jänner' })
    expect(weekTitle('2026-12-27', today, de, 'de')).toEqual({ title: 'Letzte Woche', date: '21. bis 27. Dezember' })
    expect(weekTitle('2027-01-13', today, de, 'de')).toEqual({ title: '11. bis 17. Jänner', date: 'In 2 Wochen' })
    expect(weekTitle('2027-01-13', today, en, 'en')).toEqual({ title: 'January 11 to 17', date: 'In 2 weeks' })
    expect(weekTitle('2026-12-28', today, en, 'en')).toEqual({ title: 'This week', date: 'December 28 to January 3' })
  })
})

describe('what an entry was understood as', () => {
  const chips = (text: string, lang: Settings['language'] = 'de') => chipsOf(parseEntry(text, now, lang), today, tr(lang), lang).map((c) => `${c.chip}: ${c.label}`)

  it('shows day, time and length', () => {
    expect(chips('Zahnarzt Do 15 Uhr')).toEqual(['day: Do, 31.12.', 'time: 15:00'])
    expect(chips('Nachhilfe morgen von 15 bis 16:30 Uhr')).toEqual(['day: Morgen', 'time: 15:00', 'minutes: 1 h 30 min'])
    expect(chips('Gym heute Abend 1 Stunde')).toEqual(['day: Heute', 'part: Abend', 'minutes: 1 h'])
    expect(chips('dentist thursday 3pm', 'en')).toEqual(['day: Thu, 12/31', 'time: 3:00 pm'])
  })

  it('shows tests and what comes back every week', () => {
    expect(chips('Mathe-Test am Donnerstag')).toEqual(['day: Do, 31.12.', 'test: Test'])
    expect(chips('jeden Montag Training 18 Uhr')).toEqual(['repeat: Jeden Montag', 'time: 18:00'])
    expect(chips('jeden Montag ab 11.1. Training bis 24.6.')).toEqual(['repeat: Jeden Montag', 'until: bis Do, 24.6.', 'day: ab Mo, 11.1.'])
  })
})

describe('small words', () => {
  it('writes lengths the short way', () => {
    expect([5, 45, 60, 90, 120].map(minutesLabel)).toEqual(['5 min', '45 min', '1 h', '1 h 30 min', '2 h'])
  })

  it('writes repetition as a sentence', () => {
    expect(repeatLabel([1], de, 'de')).toBe('Jeden Montag')
    expect(repeatLabel([3, 1], de, 'de')).toBe('Mo und Mi')
    expect(repeatLabel([0, 1, 2, 3, 4, 5, 6], de, 'de')).toBe('Täglich')
    expect(repeatLabel([1], en, 'en')).toBe('Every Monday')
  })

  it('names parts of the day', () => {
    expect((['morning', 'afternoon', 'evening'] as const).map((p) => partLabel(p, de))).toEqual(['Vormittag', 'Nachmittag', 'Abend'])
  })

  it('calls leftovers by their day only when they are all from yesterday', () => {
    expect(overdueTitle([item({ title: 'A', day: '2026-12-27' })], today, de)).toBe('Offen von gestern')
    expect(overdueTitle([item({ title: 'A', day: '2026-12-27' }), item({ title: 'B', day: '2026-12-23' })], today, de)).toBe('Noch offen')
  })

  it('says what is special about an entry, and nothing when nothing is', () => {
    expect(factsOf(item({ title: 'Oma anrufen' }), today, de, 'de')).toBe('')
    expect(factsOf(item({ title: 'Mathe', minutes: 45, note: 'Kapitel 3\nund 4' }), today, de, 'de')).toBe('45\u00a0min, Kapitel 3 und 4')
    expect(factsOf(item({ title: 'Mathe üben', kind: 'study', minutes: 45, examDay: '2026-12-31' }), today, de, 'de')).toBe('45\u00a0min, für den Test am Do,\u00a031.12.')
    expect(factsOf(item({ title: 'Mathe üben', kind: 'study', minutes: 45, examDay: '2026-12-29' }), today, de, 'de')).toBe('45\u00a0min, für den Test morgen')
    expect(factsOf(item({ title: 'Kino', minutes: 150 }), today, de, 'de')).toBe('2\u00a0h\u00a030\u00a0min')
  })

  it('counts down to a test', () => {
    const exam = { id: 'e', ids: ['e'], day: '2026-12-31', title: 'Mathematik Schularbeit', subject: 'Mathematik', from: '', big: true }
    expect(examLine(exam, today, 'de')).toBe('Mathematik Schularbeit in 3 Tagen')
    expect(examLine({ ...exam, day: '2026-12-29' }, today, 'de')).toBe('Mathematik Schularbeit morgen')
    expect(examLine({ ...exam, day: '2026-12-28' }, today, 'de')).toBe('Mathematik Schularbeit heute')
    expect(examLine({ ...exam, title: 'Math test' }, today, 'en')).toBe('Math test in 3 days')
  })
})

describe('telling what happened', () => {
  const text = (over: { items?: string[][]; series?: string[] }, shown: string | null = today) =>
    addedText({ items: (over.items ?? []).map(([title, day]) => item({ title, day: day ?? null })), series: (over.series ?? []).map((title) => series({ title, days: [1] })) }, shown, today, de, 'de')

  it('puts a day into a sentence', () => {
    expect(['2026-12-28', '2026-12-29', '2026-12-31'].map((d) => onDay(d, today, de, 'de'))).toEqual(['heute', 'morgen', 'am Do, 31.12.'])
    expect(onDay('2026-12-31', today, en, 'en')).toBe('on Thu, 12/31')
  })

  it('says where something went when it is not on screen', () => {
    expect(text({ items: [['Zahnarzt', '2026-12-31']] })).toBe('„Zahnarzt“ steht am Do, 31.12. im Plan.')
    expect(text({ items: [['Gym', '2026-12-29']] })).toBe('„Gym“ steht morgen im Plan.')
    expect(text({ items: [['Rad putzen']] })).toBe('„Rad putzen“ liegt im Eingang.')
    expect(text({ series: ['Training'] })).toBe('„Training“ steht jetzt jede Woche im Plan.')
    expect(text({ items: [['Gym', today], ['Oma', '2026-12-29']] })).toBe('2 Einträge hinzugefügt.')
  })

  it('is quiet when you can see it', () => {
    expect(text({ items: [['Gym', today]] })).toBeNull()
    expect(text({ items: [['Gym', today], ['Oma', today]] })).toBeNull()
    expect(text({})).toBeNull()
  })

  it('always says it in the week view', () => {
    expect(text({ items: [['Rad putzen']] }, null)).toBe('„Rad putzen“ liegt im Eingang.')
    expect(text({ items: [['Gym', today]] }, null)).toBe('„Gym“ steht heute im Plan.')
  })
})

describe('the mark of a day', () => {
  it('is readable without colours', () => {
    const progress = { done: 2, total: 4 }
    expect((['kept', 'missed', 'saved', 'open', 'planned', null] as const).map((m) => markLabel(m, progress, de))).toEqual(['geschafft', 'verpasst', 'verpasst, Streak geschützt', '2 von 4 erledigt', '4 geplant', ''])
  })
})

describe('the column of times', () => {
  it('names a time, and a part of the day once for all that follows', () => {
    const at = (title: string, over: object) => item({ title, day: today, ...over })
    const s = planState({
      items: [at('Zahnarzt', { time: '15:00' }), at('Lernen', { part: 'afternoon' }), at('Lesen', { part: 'afternoon' }), at('Gym', { part: 'evening' }), at('Oma', {})],
      feeds: [feed([lesson(today, '08:00', '08:50', 'Mathematik')]), feed([{ id: 'e', day: today, from: '', to: '', title: 'Geburtstag', state: 'normal', kind: 'event' }], { id: 'calendar' })],
    })
    expect(gutters(rowsOn(s, today), de, 'de')).toEqual(['ganztags', '8:00', 'Nachmittag', '', '15:00', 'Abend', 'irgendwann'])
  })

  it('stays empty when nothing has a time', () => {
    const s = planState({ items: [item({ title: 'Oma', day: today }), item({ title: 'Lesen', day: today })] })
    expect(gutters(rowsOn(s, today), de, 'de')).toEqual(['', ''])
  })

  it('puts a test without a time under what is there all day', () => {
    const exam = lesson(today, '', '', 'Mathe Test', { kind: 'exam' })
    expect(gutters(rowsOn(planState({ feeds: [feed([exam])] }), today), de, 'de')).toEqual([''])
    expect(gutters(rowsOn(planState({ feeds: [feed([exam, lesson(today, '08:00', '08:50', 'Englisch', { state: 'cancelled' })])] }), today), de, 'de')).toEqual(['ganztags', ''])
  })
})

describe('the school day', () => {
  const day = '2026-12-28'
  const maths = (from: string, to: string, over = {}) => lesson(day, from, to, 'Mathematik', { place: 'R12', ...over })

  it('joins double lessons, across the short break too', () => {
    const blocks = lessonBlocks([maths('08:00', '08:50'), maths('08:55', '09:45'), lesson(day, '10:00', '10:50', 'Englisch')])
    expect(blocks.map((b) => [b.from, b.to, b.title])).toEqual([['08:00', '09:45', 'Mathematik'], ['10:00', '10:50', 'Englisch']])
  })

  it('keeps apart what is not the same', () => {
    expect(lessonBlocks([maths('08:00', '08:50'), maths('08:50', '09:40', { place: 'R7', state: 'changed' })])).toHaveLength(2)
    expect(lessonBlocks([maths('08:00', '08:50'), maths('11:00', '11:50')])).toHaveLength(2)
    expect(lessonBlocks([maths('08:00', '08:50'), maths('08:50', '09:40', { state: 'cancelled' })])).toHaveLength(2)
  })

  it('leaves its lessons untouched', () => {
    const first = maths('08:00', '08:50')
    lessonBlocks([first, maths('08:50', '09:40')])
    expect(first.to).toBe('08:50')
  })

  it('says until when, and what is off', () => {
    const school = { from: '08:00', to: '13:35', lessons: [maths('08:00', '08:50')], off: [] }
    expect(schoolWords(school, de, 'de')).toEqual({ title: 'Schule', sub: 'bis 13:35' })
    expect(schoolWords({ ...school, off: [maths('09:00', '09:50', { state: 'cancelled' })] }, de, 'de').sub).toBe('bis 13:35, Mathematik entfällt')
    expect(schoolWords({ ...school, off: [maths('09:00', '09:50'), maths('09:50', '10:40')] }, de, 'de').sub).toBe('bis 13:35, Mathematik entfällt')
    expect(schoolWords({ ...school, off: [maths('09:00', '09:50'), lesson(day, '10:00', '10:50', 'Englisch')] }, de, 'de').sub).toBe('bis 13:35, 2 Stunden entfallen')
    expect(schoolWords({ from: '', to: '', lessons: [], off: [maths('08:00', '08:50')] }, de, 'de')).toEqual({ title: 'Schule entfällt', sub: '' })
    expect(schoolWords(school, en, 'en')).toEqual({ title: 'School', sub: 'until 1:35 pm' })
  })
})

describe('a line in the week', () => {
  const lines = (over: Parameters<typeof planState>[0]) => rowsOn(planState(over), today).map((row) => weekLine(row, de, 'de'))

  it('says when something is and how long it takes', () => {
    expect(lines({ items: [item({ title: 'Zahnarzt', day: today, time: '15:00', minutes: 30 })] })).toEqual([{ title: 'Zahnarzt', sub: '15:00, 30\u00a0min' }])
    expect(lines({ items: [item({ title: 'Gym', day: today, part: 'evening', minutes: 60 })] })).toEqual([{ title: 'Gym', sub: 'Abend, 1\u00a0h' }])
    expect(lines({ items: [item({ title: 'Oma anrufen', day: today, note: 'Geburtstag' })] })).toEqual([{ title: 'Oma anrufen', sub: '' }])
  })

  it('shows school as one block with its hours', () => {
    const events = [lesson(today, '08:00', '08:50', 'Mathematik'), lesson(today, '12:45', '13:35', 'Physik'), lesson(today, '10:00', '10:50', 'Geschichte', { state: 'cancelled' })]
    expect(lines({ feeds: [feed(events)] })).toEqual([{ title: 'Schule', sub: '8:00 bis 13:35, Geschichte entfällt' }])
    expect(lines({ feeds: [feed([lesson(today, '08:00', '08:50', 'Mathematik', { state: 'cancelled' })])] })).toEqual([{ title: 'Schule entfällt', sub: '' }])
  })

  it('shows appointments with their place and tests with their hour', () => {
    const event = (over: Partial<FeedEvent>) => lesson(today, '17:00', '18:00', 'Elternsprechtag', { kind: 'event', ...over })
    expect(lines({ feeds: [feed([event({ place: 'Aula' })])] })).toEqual([{ title: 'Elternsprechtag', sub: '17:00 bis 18:00, Aula' }])
    expect(lines({ feeds: [feed([event({ to: '' })])] })).toEqual([{ title: 'Elternsprechtag', sub: '17:00' }])
    expect(lines({ feeds: [feed([event({ from: '', to: '', title: 'Geburtstag Oma' })])] })).toEqual([{ title: 'Geburtstag Oma', sub: '' }])
    expect(lines({ feeds: [feed([lesson(today, '08:00', '09:45', 'Mathematik Schularbeit', { kind: 'exam', note: 'Kapitel 4' })])] })).toEqual([{ title: 'Mathematik Schularbeit', sub: '8:00' }])
  })
})

describe('the streak in words', () => {
  const streak = (over: Partial<Streak> = {}): Streak => ({ current: 12, best: 12, shields: 1, saved: [], runs: [], reached: 7, next: 14, today: 'open', pending: null, ...over })
  const words = (over: Partial<Streak> = {}) => Object.values(streakWords(streak(over), { done: 2, total: 4 }, de))

  it('has the number and how today is going', () => {
    expect(words()).toEqual(['12 Tage Streak', '2 von 4 heute'])
    expect(words({ current: 1, today: 'kept' })).toEqual(['1 Tag Streak', 'Heute geschafft'])
    expect(words({ today: null })).toEqual(['12 Tage Streak', 'Heute nichts geplant'])
    expect(words({ current: 0 })).toEqual(['Streak starten', '2 von 4 heute'])
  })

  it('puts what can still be saved first', () => {
    expect(words({ pending: '2026-12-27' })).toEqual(['12 Tage Streak', 'Gestern noch offen, zählt bis 12 Uhr'])
  })

  it('says how far it is to the next milestone', () => {
    const next = (over: Partial<Streak> = {}) => streakNext(streak(over), de)
    expect(next()).toBe('Noch 2 Tage bis zum nächsten Outfit.')
    expect(next({ current: 13, today: 'kept' })).toBe('Noch ein Tag bis zum nächsten Outfit.')
    expect(next({ current: 13 })).toBe('Hak heute alles ab, dann gibt es ein neues Outfit.')
    expect(next({ current: 12, best: 20, reached: 14 })).toBe('Noch 2 Tage, dann sind es 14.')
    expect(next({ current: 13, best: 20, reached: 14, today: 'kept' })).toBe('Noch ein Tag, dann sind es 14.')
    expect(next({ current: 400, best: 400, reached: 365, next: 730 })).toBe('Noch 330 Tage, dann sind es 730.')
  })

  it('invites to start when there is no streak', () => {
    const next = (over: Partial<Streak>) => streakNext(streak({ current: 0, best: 7, reached: 7, next: 3, ...over }), de)
    expect(next({ today: 'open' })).toBe('Hak heute alles ab, dann startet deine Streak.')
    expect(next({ today: null })).toBe('Trag etwas für heute ein und hak es ab, dann startet deine Streak.')
  })
})
