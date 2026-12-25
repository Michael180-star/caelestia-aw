import { describe, expect, it } from 'vitest'
import { linesOf, parseEntry, type Entry } from './parse'

const now = new Date(2026, 11, 28, 10, 0).getTime()
type Want = Partial<Omit<Entry, 'title' | 'chips' | 'more'>>
const EMPTY: Want = { day: null, part: null, time: null, minutes: null, repeat: null, until: null, kind: 'todo' }

const german: [string, Want, string][] = [
  ['Zahnarzt Do 15 Uhr', { day: '2026-12-31', time: '15:00' }, 'Zahnarzt'],
  ['Zahnarzt am Donnerstag um 15 Uhr', { day: '2026-12-31', time: '15:00' }, 'Zahnarzt'],
  ['zahnarzt do 15 uhr', { day: '2026-12-31', time: '15:00' }, 'Zahnarzt'],
  ['Do Zahnarzt', { day: '2026-12-31' }, 'Zahnarzt'],
  ['Zahnarzt um 3', { time: '15:00' }, 'Zahnarzt'],
  ['Zahnarzt um drei', { time: '15:00' }, 'Zahnarzt'],
  ['um halb 4 Friseur', { time: '15:30' }, 'Friseur'],
  ['Friseur viertel nach 4', { time: '16:15' }, 'Friseur'],
  ['Laufen morgen früh um 6', { day: '2026-12-29', part: 'morning', time: '06:00' }, 'Laufen'],
  ['Bus 06:15', { time: '06:15' }, 'Bus'],
  ['Kino morgen 20:15', { day: '2026-12-29', time: '20:15' }, 'Kino'],
  ['Kino morgen Abend um 8', { day: '2026-12-29', part: 'evening', time: '20:00' }, 'Kino'],
  ['Mathe-Test am Donnerstag', { day: '2026-12-31', kind: 'test' }, 'Mathe-Test'],
  ['Am Freitag Englisch Schularbeit', { day: '2027-01-01', kind: 'test' }, 'Englisch Schularbeit'],
  ['Mathe SA nächsten Freitag', { day: '2027-01-08', kind: 'test' }, 'Mathe SA'],
  ['Vokabeltest Latein übermorgen', { day: '2026-12-30', kind: 'test' }, 'Vokabeltest Latein'],
  ['Ich habe am Donnerstag einen Mathe-Test', { day: '2026-12-31', kind: 'test' }, 'Mathe-Test'],
  ['Physik Klausur 14.1. 3. Stunde', { day: '2027-01-14', kind: 'test' }, 'Physik Klausur 3. Stunde'],
  ['Für den Mathe-Test lernen morgen', { day: '2026-12-29' }, 'Für den Mathe-Test lernen'],
  ['Deutsch Schularbeit verbessern am Mi', { day: '2026-12-30' }, 'Deutsch Schularbeit verbessern'],
  ['Mathe-Test', {}, 'Mathe-Test'],
  ['Heute Gym', { day: '2026-12-28' }, 'Gym'],
  ['Gym heute Abend 1 Stunde', { day: '2026-12-28', part: 'evening', minutes: 60 }, 'Gym'],
  ['Gym abends', { part: 'evening' }, 'Gym'],
  ['Gym am Abend', { part: 'evening' }, 'Gym'],
  ['Gym Mi Abend', { day: '2026-12-30', part: 'evening' }, 'Gym'],
  ['Gym Mittwochabend', { day: '2026-12-30', part: 'evening' }, 'Gym'],
  ['heute morgen Müll rausbringen', { day: '2026-12-28', part: 'morning' }, 'Müll rausbringen'],
  ['nach der Schule Bücher zurückbringen', { part: 'afternoon' }, 'Bücher zurückbringen'],
  ['In der Früh Hund rausgehen', { part: 'morning' }, 'Hund rausgehen'],
  ['Oma anrufen', {}, 'Oma anrufen'],
  ['Ich muss am Samstag zu Oma', { day: '2027-01-02' }, 'Zu Oma'],
  ['Erinnere mich morgen an den Müll', { day: '2026-12-29' }, 'Müll'],
  ['Zimmer aufräumen sa', { day: '2027-01-02' }, 'Zimmer aufräumen'],
  ['So Oma besuchen', { day: '2027-01-03' }, 'Oma besuchen'],
  ['Oma besuchen am So', { day: '2027-01-03' }, 'Oma besuchen'],
  ['Zimmer aufräumen am Wochenende', { day: '2027-01-02' }, 'Zimmer aufräumen'],
  ['Montag Referat', { day: '2027-01-04' }, 'Referat'],
  ['Referat kommenden Freitag', { day: '2027-01-01' }, 'Referat'],
  ['Referat nächste Woche Donnerstag', { day: '2027-01-07' }, 'Referat'],
  ['Referat Do nächste Woche', { day: '2027-01-07' }, 'Referat'],
  ['Referat bis Freitag fertig machen', { day: '2027-01-01' }, 'Referat fertig machen'],
  ['Buch zurückgeben in 3 Tagen', { day: '2026-12-31' }, 'Buch zurückgeben'],
  ['In einer Woche Fahrrad abholen', { day: '2027-01-04' }, 'Fahrrad abholen'],
  ['Skikurs 3.1.', { day: '2027-01-03' }, 'Skikurs'],
  ['Skikurs am 3. Jänner', { day: '2027-01-03' }, 'Skikurs'],
  ['Skikurs So 3.1. 9 Uhr', { day: '2027-01-03', time: '09:00' }, 'Skikurs'],
  ['Arzt am 7.', { day: '2027-01-07' }, 'Arzt'],
  ['Geburtstag Mia 24.12.', { day: '2027-12-24' }, 'Geburtstag Mia'],
  ['Mathe lernen 45 min', { minutes: 45 }, 'Mathe lernen'],
  ['Mathe lernen 45 Minuten heute', { day: '2026-12-28', minutes: 45 }, 'Mathe lernen'],
  ['1,5 Stunden Physik', { minutes: 90 }, 'Physik'],
  ['eine halbe Stunde lesen', { minutes: 30 }, 'Lesen'],
  ['anderthalb Stunden Klavier', { minutes: 90 }, 'Klavier'],
  ['2h Projekt', { minutes: 120 }, 'Projekt'],
  ['Projekt für zwei Stunden', { minutes: 120 }, 'Projekt'],
  ['Nachhilfe morgen von 15 bis 16:30 Uhr', { day: '2026-12-29', time: '15:00', minutes: 90 }, 'Nachhilfe'],
  ['Nachhilfe 15-17 Uhr', { time: '15:00', minutes: 120 }, 'Nachhilfe'],
  ['Nachhilfe von 3 bis 5', { time: '15:00', minutes: 120 }, 'Nachhilfe'],
  ['Party ab 19 Uhr', { time: '19:00' }, 'Party'],
  ['Party ab 19 Uhr bis 23 Uhr', { time: '19:00', minutes: 240 }, 'Party'],
  ['Zahnarzt am Donnerstag um 15 Uhr.', { day: '2026-12-31', time: '15:00' }, 'Zahnarzt'],
  ['Oma anrufen.', {}, 'Oma anrufen'],
  ['Am Freitag Mathe-Test.', { day: '2027-01-01', kind: 'test' }, 'Mathe-Test'],
  ['Zucker, Mehl usw.', {}, 'Zucker, Mehl usw.'],
  ['Und dann …', {}, 'Und dann …'],
  ['In 2 Stunden Wäsche', { day: '2026-12-28', time: '12:00' }, 'Wäsche'],
  ['jeden Montag Training 18 Uhr', { repeat: [1], time: '18:00' }, 'Training'],
  ['Training jeden Mo und Mi 18 Uhr 90 min', { repeat: [1, 3], time: '18:00', minutes: 90 }, 'Training'],
  ['Training Mo und Mi abends', { repeat: [1, 3], part: 'evening' }, 'Training'],
  ['Gym Mo, Mi, Fr', { repeat: [1, 3, 5] }, 'Gym'],
  ['montags und donnerstags Gitarre', { repeat: [1, 4] }, 'Gitarre'],
  ['täglich 20 min Vokabeln', { repeat: [0, 1, 2, 3, 4, 5, 6], minutes: 20 }, 'Vokabeln'],
  ['jeden Tag lesen', { repeat: [0, 1, 2, 3, 4, 5, 6] }, 'Lesen'],
  ['jeden Abend Zimmer lüften', { repeat: [0, 1, 2, 3, 4, 5, 6], part: 'evening' }, 'Zimmer lüften'],
  ['werktags um 7 Frühstück machen', { repeat: [1, 2, 3, 4, 5], time: '07:00' }, 'Frühstück machen'],
  ['Mo–Fr Vokabeln', { repeat: [1, 2, 3, 4, 5] }, 'Vokabeln'],
  ['jedes Wochenende Rasen mähen', { repeat: [0, 6] }, 'Rasen mähen'],
  ['ab 4.1. jeden Montag Nachhilfe', { day: '2027-01-04', repeat: [1] }, 'Nachhilfe'],
  ['bis Freitag jeden Tag 30 min Mathe lernen', { repeat: [0, 1, 2, 3, 4, 5, 6], until: '2027-01-01', minutes: 30 }, 'Mathe lernen'],
  ['jeden Tag außer Sonntag Vokabeln', { repeat: [1, 2, 3, 4, 5, 6] }, 'Vokabeln'],
  ['nächste Woche Zimmer streichen', { day: '2027-01-04' }, 'Zimmer streichen'],
  ['mittags Oma anrufen', { part: 'afternoon' }, 'Oma anrufen'],
  ['Samstag Vormittag Einkaufen', { day: '2027-01-02', part: 'morning' }, 'Einkaufen'],
  ['Do. 14.1. Mathe Klausur', { day: '2027-01-14', kind: 'test' }, 'Mathe Klausur'],
  ['viertel 4 Nachhilfe', { time: '15:15' }, 'Nachhilfe'],
  ['Training 1h30', { minutes: 90 }, 'Training'],
  ['Training 1 Stunde 30 Minuten', { minutes: 90 }, 'Training'],
  ['In 30 Minuten Pizza rausholen', { day: '2026-12-28', time: '10:30' }, 'Pizza rausholen'],
  ['In 20 Stunden Wecker', { day: '2026-12-29', time: '06:00' }, 'Wecker'],
  ['Denk dran: Sportzeug', {}, 'Sportzeug'],
  ['Mathe HÜ S. 45 Nr. 3-5 bis Donnerstag', { day: '2026-12-31' }, 'Mathe HÜ S. 45 Nr. 3-5'],
  ['Hausübung vom Montag machen', {}, 'Hausübung vom Montag machen'],
  ['Attest abgeben am Montag', { day: '2027-01-04' }, 'Attest abgeben'],
  ['Mathe-Test unterschreiben lassen morgen', { day: '2026-12-29' }, 'Mathe-Test unterschreiben lassen'],
  ['Buch um 5 Euro kaufen', {}, 'Buch um 5 Euro kaufen'],
  ['To Do Liste schreiben', {}, 'To Do Liste schreiben'],
  ['Aufgaben 3 bis 5 rechnen', {}, 'Aufgaben 3 bis 5 rechnen'],
  ['so früh wie möglich Oma anrufen', {}, 'So früh wie möglich Oma anrufen'],
  ['Mathe SA 15.1.', { day: '2027-01-15', kind: 'test' }, 'Mathe SA'],
  ['SA Mathe am Freitag', { day: '2027-01-01', kind: 'test' }, 'SA Mathe'],
  ['SA 15 Uhr Zahnarzt', { day: '2027-01-02', time: '15:00' }, 'Zahnarzt'],
  ['Am Freitag habe ich einen Mathe-Test', { day: '2027-01-01', kind: 'test' }, 'Mathe-Test'],
  ['Am 15.1. ist Mathe Schularbeit', { day: '2027-01-15', kind: 'test' }, 'Mathe Schularbeit'],
  ['Der Mathe-Test ist am 14.1. um 8 Uhr', { day: '2027-01-14', time: '08:00', kind: 'test' }, 'Der Mathe-Test'],
  ['Morgen muss ich noch Oma anrufen', { day: '2026-12-29' }, 'Oma anrufen'],
  ['Heute noch Wäsche waschen', { day: '2026-12-28' }, 'Wäsche waschen'],
  ['Bank anrufen Vormittag', { part: 'morning' }, 'Bank anrufen'],
  ['Projekt am WE', { day: '2027-01-02' }, 'Projekt'],
  ['Kino um 8', { time: '20:00' }, 'Kino'],
  ['Abendessen um 7', { time: '19:00' }, 'Abendessen'],
  ['Frühstück um 8', { time: '08:00' }, 'Frühstück'],
  ['So viel Mathe', {}, 'So viel Mathe'],
  ['So, Mathe', {}, 'So, Mathe'],
  ['Fr. Müller anrufen', {}, 'Fr. Müller anrufen'],
  ['To do Liste schreiben', {}, 'To do Liste schreiben'],
  ['Kapitel 3 lesen', {}, 'Kapitel 3 lesen'],
  ['Kapitel 3.2 lesen', {}, 'Kapitel 3.2 lesen'],
  ['Aufgabe 3.2. rechnen', {}, 'Aufgabe 3.2. rechnen'],
  ['50 Vokabeln', {}, '50 Vokabeln'],
  ['Seite 15-16', {}, 'Seite 15-16'],
  ['Kapitel 10 am Montag', { day: '2027-01-04' }, 'Kapitel 10'],
  ['Guten Morgen Karte basteln', {}, 'Guten Morgen Karte basteln'],
  ['Um ein Buch bitten', {}, 'Um ein Buch bitten'],
  ['Abendessen kochen', {}, 'Abendessen kochen'],
  ['Alle zwei Wochen Zimmer putzen', {}, 'Alle zwei Wochen Zimmer putzen'],
]

const english: [string, Want, string][] = [
  ['Dentist Thursday 3pm', { day: '2026-12-31', time: '15:00' }, 'Dentist'],
  ['dentist on thu at 3', { day: '2026-12-31', time: '15:00' }, 'Dentist'],
  ['Math test on Thursday', { day: '2026-12-31', kind: 'test' }, 'Math test'],
  ['Biology exam next Friday', { day: '2027-01-08', kind: 'test' }, 'Biology exam'],
  ['Study for the math test tomorrow', { day: '2026-12-29' }, 'Study for the math test'],
  ['Call grandma tomorrow evening', { day: '2026-12-29', part: 'evening' }, 'Call grandma'],
  ['Gym tonight for an hour', { day: '2026-12-28', part: 'evening', minutes: 60 }, 'Gym'],
  ['do the dishes', {}, 'Do the dishes'],
  ['Practice every Monday at 6pm', { repeat: [1], time: '18:00' }, 'Practice'],
  ['practice mon and wed', { repeat: [1, 3] }, 'Practice'],
  ['read every day for 20 minutes', { repeat: [0, 1, 2, 3, 4, 5, 6], minutes: 20 }, 'Read'],
  ['run on weekdays at 6:30', { repeat: [1, 2, 3, 4, 5], time: '06:30' }, 'Run'],
  ['tutoring from 3 to 4:30pm on Friday', { day: '2027-01-01', time: '15:00', minutes: 90 }, 'Tutoring'],
  ['return the book in 3 days', { day: '2026-12-31' }, 'Return the book'],
  ['ski course on January 3', { day: '2027-01-03' }, 'Ski course'],
  ['clean up on the weekend', { day: '2027-01-02' }, 'Clean up'],
  ['walk the dog in the morning', { part: 'morning' }, 'Walk the dog'],
  ['homework after school', { part: 'afternoon' }, 'Homework'],
  ['I have to clean my room on Saturday', { day: '2027-01-02' }, 'Clean my room'],
  ['remind me tomorrow to call Mia', { day: '2026-12-29' }, 'Call Mia'],
  ['lunch with Mia at noon', { time: '12:00' }, 'Lunch with Mia'],
  ['30 min piano', { minutes: 30 }, 'Piano'],
  ['half an hour of reading', { minutes: 30 }, 'Reading'],
  ['the day after tomorrow haircut', { day: '2026-12-30' }, 'Haircut'],
  ['quarter past 4 piano', { time: '16:15' }, 'Piano'],
  ['read every day except Sunday', { repeat: [1, 2, 3, 4, 5, 6] }, 'Read'],
  ["don't forget to buy milk", {}, 'Buy milk'],
  ['Buy the latest issue on Friday', { day: '2027-01-01' }, 'Buy the latest issue'],
  ['Dinner at 7', { time: '19:00' }, 'Dinner'],
  ['On Friday I have a math test', { day: '2027-01-01', kind: 'test' }, 'Math test'],
  ['She sat in the sun', {}, 'She sat in the sun'],
  ['Read 24 pages', {}, 'Read 24 pages'],
]

const pick = ({ title: _title, chips: _chips, more: _more, ...rest }: Entry): Want => rest

describe('entries', () => {
  it.each(german)('%s', (text, want, title) => {
    const entry = parseEntry(text, now, 'de')
    expect({ ...pick(entry), title: entry.title }).toEqual({ ...EMPTY, ...want, title })
  })

  it.each(english)('%s', (text, want, title) => {
    const entry = parseEntry(text, now, 'en')
    expect({ ...pick(entry), title: entry.title }).toEqual({ ...EMPTY, ...want, title })
  })

  it('names what it understood, and leaves what was tapped away', () => {
    expect(parseEntry('Mathe-Test am Donnerstag um 9 Uhr 50 min', now, 'de').chips).toEqual(['day', 'time', 'minutes', 'test'])
    expect(parseEntry('Training jeden Mo abends', now, 'de').chips).toEqual(['repeat', 'part'])
    expect(parseEntry('Oma anrufen', now, 'de').chips).toEqual([])
    expect(parseEntry('Corona-Test morgen', now, 'de', ['test'])).toMatchObject({ title: 'Corona-Test', kind: 'todo', day: '2026-12-29', chips: ['day'] })
    expect(parseEntry('Film Morgen um 8', now, 'de', ['day'])).toMatchObject({ title: 'Film Morgen', day: null, time: '08:00' })
    expect(parseEntry('Gym morgen Abend', now, 'de', ['part'])).toMatchObject({ title: 'Gym Abend', day: '2026-12-29', part: null })
  })

  it('a test needs a day, its own or the one on screen', () => {
    expect(parseEntry('Mathe-Test', now, 'de')).toMatchObject({ kind: 'todo', chips: [] })
    expect(parseEntry('Mathe-Test', now, 'de', [], '2026-12-31')).toMatchObject({ kind: 'test', day: null, chips: ['test'] })
  })

  it('notices when one sentence holds several things', () => {
    expect(parseEntry('morgen Zahnarzt und am Freitag Mathe-Test', now, 'de').more).toBe(true)
    expect(parseEntry('Zahnarzt morgen um 15 Uhr', now, 'de').more).toBe(false)
  })

  it.each([
    'Zahnarzt am Donnerstag um 15 Uhr, dann Oma anrufen und am Abend Gym',
    'Um 15 Uhr Zahnarzt und abends Gym',
    'Gym zweimal diese Woche',
    'Gym 3x die Woche',
    'Lernen für Mathe auf die Woche verteilen',
    'Wann habe ich Zeit fürs Gym?',
    'Kannst du mir die Woche planen',
    'Plan mir den Samstag',
  ])('%s is something for Claude', (text) => {
    expect(parseEntry(text, now, 'de').more).toBe(true)
  })

  it.each(['Flyer verteilen', 'Dann Gym', 'Plan für die Party schreiben', 'Kino morgen Abend um 8', 'Laufen morgen früh um 6', 'Mittagessen mittags um 12', 'Zweimal Milch kaufen', 'Gym heute Abend 18:30'])('%s is a plain entry', (text) => {
    expect(parseEntry(text, now, 'de').more).toBe(false)
  })

  it('hands questions and several times over in English too', () => {
    expect(['Gym three times a week', 'Can you plan my week', 'When do I have time?', 'Dentist at 3pm, then call Mia'].map((text) => parseEntry(text, now, 'en').more)).toEqual([true, true, true, true])
    expect(['Buy milk', 'Dentist at 3pm'].map((text) => parseEntry(text, now, 'en').more)).toEqual([false, false])
  })

  it.each(['Mathetest wurde auf Freitag verschoben', 'Kein Training am Mittwoch', 'Training fällt morgen aus', 'Zahnarzt statt Donnerstag am Freitag', 'verschieb das Training auf Dienstag'])('%s is a change, not an entry', (text) => {
    expect(parseEntry(text, now, 'de').more).toBe(true)
  })

  it('leaves long texts to Claude', () => {
    const text = `Morgen ${'viel zu erzählen und '.repeat(20)}`
    expect(parseEntry(text, now, 'de')).toMatchObject({ title: text.trim(), day: null, more: true, chips: [] })
  })

  it('keeps the text when nothing but a time is left', () => {
    expect(parseEntry('morgen 15 Uhr', now, 'de')).toMatchObject({ title: 'morgen 15 Uhr', day: '2026-12-29', time: '15:00' })
  })

  it('today by name means next week', () => {
    expect(parseEntry('Zahnarzt Montag 15 Uhr', now, 'de').day).toBe('2027-01-04')
  })

  it('every line is an entry of its own', () => {
    expect(linesOf('Gym heute\n\n- Oma anrufen\n* Zahnarzt Do\n[ ] Müll')).toEqual(['Gym heute', 'Oma anrufen', 'Zahnarzt Do', 'Müll'])
    expect(linesOf('1. Gym\n2) Oma')).toEqual(['Gym', 'Oma'])
    expect(linesOf('3. Kapitel lesen')).toEqual(['3. Kapitel lesen'])
  })
})
