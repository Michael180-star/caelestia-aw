import { describe, expect, it } from 'vitest'
import { calendarUrl, parseCalendar } from './calendar'

const NEW_YORK = `BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
DTSTART:20070311T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
DTSTART:20071104T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE`
const VIENNA = `BEGIN:VTIMEZONE
TZID:Europe/Vienna
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`

const calendar = (...parts: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//DE', 'X-WR-CALNAME:Privat', ...parts, 'END:VCALENDAR'].join('\n').replaceAll('\n', '\r\n')
const event = (uid: string, ...lines: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20261001T080000Z', ...lines, 'END:VEVENT'].join('\n')
const read = (text: string, from = '2026-10-19', to = '2026-11-08', lessons = false) => parseCalendar(text, from, to, lessons).events
const times = (text: string, from?: string, to?: string) => read(text, from, to).map((e) => `${e.day} ${e.from}-${e.to} ${e.title}`)

describe('calendar links', () => {
  it('are taken as https only', () => {
    expect(calendarUrl(' webcal://example.test/a.ics?x=1 ')).toBe('https://example.test/a.ics?x=1')
    expect(calendarUrl('http://example.test/a.ics')).toBe('https://example.test/a.ics')
    expect(calendarUrl('https://example.test/a.ics')).toBe('https://example.test/a.ics')
    for (const bad of ['', 'kalender', 'file:///etc/passwd', 'javascript:alert(1)', 'https://', 'ftp://example.test/a.ics']) expect(calendarUrl(bad)).toBeNull()
  })
})

describe('reading a calendar', () => {
  it('shows times where the human is', () => {
    const text = calendar(
      NEW_YORK,
      event('a', 'SUMMARY:Call', 'DTSTART;TZID=America/New_York:20261020T090000', 'DTEND;TZID=America/New_York:20261020T093000'),
      event('b', 'SUMMARY:Zahnarzt', 'LOCATION:Hauptstraße 5\\, 2. Stock', 'DESCRIPTION:Karte\\nmitnehmen', 'DTSTART:20261021T130000Z', 'DURATION:PT45M'),
      event('c', 'SUMMARY:Anruf', 'DTSTART:20261022T170000'),
    )
    expect(parseCalendar(text, '2026-10-19', '2026-11-08')).toEqual({
      name: 'Privat',
      events: [
        { id: 'calendar:a', day: '2026-10-20', from: '15:00', to: '15:30', title: 'Call', state: 'normal', kind: 'event' },
        { id: 'calendar:b', day: '2026-10-21', from: '15:00', to: '15:45', title: 'Zahnarzt', place: 'Hauptstraße 5, 2. Stock', note: 'Karte mitnehmen', state: 'normal', kind: 'event' },
        { id: 'calendar:c', day: '2026-10-22', from: '17:00', to: '', title: 'Anruf', state: 'normal', kind: 'event' },
      ],
    })
  })

  it('unfolds repeating events with left out, moved and cancelled ones, over the clock change', () => {
    const text = calendar(
      VIENNA,
      event('gym', 'SUMMARY:Training', 'DTSTART;TZID=Europe/Vienna:20260907T180000', 'DTEND;TZID=Europe/Vienna:20260907T193000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'EXDATE;TZID=Europe/Vienna:20261021T180000'),
      event('gym', 'SUMMARY:Training später', 'RECURRENCE-ID;TZID=Europe/Vienna:20261026T180000', 'DTSTART;TZID=Europe/Vienna:20261027T200000', 'DTEND;TZID=Europe/Vienna:20261027T210000'),
      event('gym', 'SUMMARY:Training', 'STATUS:CANCELLED', 'RECURRENCE-ID;TZID=Europe/Vienna:20261028T180000', 'DTSTART;TZID=Europe/Vienna:20261028T180000', 'DTEND;TZID=Europe/Vienna:20261028T193000'),
      event('gym', 'SUMMARY:Vorgezogen', 'RECURRENCE-ID;TZID=Europe/Vienna:20261118T180000', 'DTSTART;TZID=Europe/Vienna:20261106T100000', 'DTEND;TZID=Europe/Vienna:20261106T110000'),
      event('other', 'SUMMARY:Fremd', 'RECURRENCE-ID;TZID=Europe/Vienna:20261102T180000', 'DTSTART;TZID=Europe/Vienna:20270102T180000'),
    )
    expect(times(text)).toEqual([
      '2026-10-19 18:00-19:30 Training',
      '2026-10-27 20:00-21:00 Training später',
      '2026-11-02 18:00-19:30 Training',
      '2026-11-04 18:00-19:30 Training',
      '2026-11-06 10:00-11:00 Vorgezogen',
    ])
    expect(new Set(read(text).map((e) => e.id)).size).toBe(5)
  })

  it('follows a series that was moved from some day on', () => {
    const text = calendar(
      event('c', 'SUMMARY:Chor', 'DTSTART:20261005T170000', 'DTEND:20261005T180000', 'RRULE:FREQ=WEEKLY'),
      event('c', 'SUMMARY:Chor neu', 'RECURRENCE-ID;RANGE=THISANDFUTURE:20261026T170000', 'DTSTART:20261026T190000', 'DTEND:20261026T200000'),
    )
    expect(times(text)).toEqual(['2026-10-19 17:00-18:00 Chor', '2026-10-26 19:00-20:00 Chor neu', '2026-11-02 19:00-20:00 Chor neu'])
  })

  it('spreads long events over their days', () => {
    const text = calendar(
      event('trip', 'SUMMARY:Reise', 'DTSTART;VALUE=DATE:20261030', 'DTEND;VALUE=DATE:20261102'),
      event('birthday', 'SUMMARY:Geburtstag', 'DTSTART;VALUE=DATE:19990103', 'RRULE:FREQ=MONTHLY'),
      event('party', 'SUMMARY:Fest', 'DTSTART:20261023T200000', 'DTEND:20261025T013000'),
      event('late', 'SUMMARY:Film', 'DTSTART:20261020T210000', 'DTEND:20261021T000000'),
      event('before', 'SUMMARY:Lager', 'DTSTART;VALUE=DATE:20261015', 'DTEND;VALUE=DATE:20261020'),
    )
    expect(times(text)).toEqual([
      '2026-10-19 - Lager',
      '2026-10-20 21:00-24:00 Film',
      '2026-10-23 20:00-24:00 Fest',
      '2026-10-24 - Fest',
      '2026-10-25 00:00-01:30 Fest',
      '2026-10-30 - Reise',
      '2026-10-31 - Reise',
      '2026-11-01 - Reise',
      '2026-11-03 - Geburtstag',
    ])
  })

  it('recognizes tests, which keep their id when they move', () => {
    const exam = (day: string) => read(calendar(event('x:1@example.test', 'SUMMARY:Mathe Schularbeit', `DTSTART:${day}T080000`, `DTEND:${day}T095000`)))[0]
    expect(exam('20261022')).toMatchObject({ kind: 'exam', day: '2026-10-22', title: 'Mathe Schularbeit' })
    expect(exam('20261023').id).toBe(exam('20261022').id)
    expect(exam('20261022').id).toMatch(/^calendar:/)
    expect(read(calendar(event('y', 'SUMMARY:Biology exam', 'DTSTART:20261022T080000')))[0].kind).toBe('exam')
    expect(read(calendar(event('z', 'SUMMARY:Für den Mathe-Test lernen', 'DTSTART:20261022T080000')))[0].kind).toBe('event')
    expect(read(calendar(event('c', 'SUMMARY:Mathe-Test', 'STATUS:CANCELLED', 'DTSTART:20261022T080000')))).toEqual([])
  })

  it('takes the entries of a timetable link as lessons', () => {
    const text = calendar(
      event('1', 'SUMMARY:M', 'LOCATION:R204', 'DTSTART:20261019T080000', 'DTEND:20261019T085000'),
      event('2', 'SUMMARY:D', 'STATUS:CANCELLED', 'DTSTART:20261019T085500', 'DTEND:20261019T094500'),
      event('3', 'SUMMARY:Ferien', 'DTSTART;VALUE=DATE:20261026'),
    )
    expect(read(text, undefined, undefined, true)).toMatchObject([{ title: 'M', kind: 'lesson', state: 'normal' }, { title: 'D', kind: 'lesson', state: 'cancelled' }, { title: 'Ferien', kind: 'event', from: '', to: '' }])
  })

  it('stays quick with endless rules and leaves out what is broken', () => {
    const started = performance.now()
    const text = calendar(
      event('endless', 'SUMMARY:Endlos', 'DTSTART:20200101T000000', 'RRULE:FREQ=SECONDLY'),
      event('never', 'SUMMARY:Nie', 'DTSTART:20260101T100000', 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30'),
      event('empty', 'SUMMARY:Ohne Beginn'),
      event('odd', 'SUMMARY:Kaputt', 'DTSTART:20261399T996000'),
      event('good', `SUMMARY:${'Lang '.repeat(100)}`, 'DTSTART:20261020T100000'),
    )
    const events = read(text)
    expect(events.at(-1)!.title.length).toBeLessThanOrEqual(120)
    expect(events.filter((e) => e.title.startsWith('Lang'))).toHaveLength(1)
    expect(events.length).toBeLessThanOrEqual(2000)
    expect(performance.now() - started).toBeLessThan(3000)
  })

  it('refuses what is no calendar', () => {
    for (const text of ['', '<html></html>', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT', 'BEGIN:VCARD\r\nEND:VCARD']) expect(() => parseCalendar(text, '2026-10-19', '2026-11-08')).toThrow()
  })
})
