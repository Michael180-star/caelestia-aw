import ICAL from 'ical.js'
import { addDays } from '../plan/days'
import { isTest } from '../plan/subjects'
import { dayKey } from '../time'
import type { FeedEvent } from '../types'
import { line, NOTE, PLACE, TITLE } from './clean'

const MAX_STEPS = 20_000
const MAX_EVENTS = 2000
const MAX_DAYS = 100

export function calendarUrl(text: string): string | null {
  const link = /^(?:webcals?|https?):\/\/(\S+)$/i.exec(text.trim())
  return link && URL.canParse(`https://${link[1]}`) ? new URL(`https://${link[1]}`).href : null
}

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`
const dayOf = (time: ICAL.Time) => (time.isDate ? `${time.year}-${pad(time.month)}-${pad(time.day)}` : dayKey(time.toJSDate().getTime()))

const moment = (time: ICAL.Time) => time.convertToZone(ICAL.Timezone.utcTimezone).toString()

function slices(start: ICAL.Time, end: ICAL.Time): { day: string; from: string; to: string }[] {
  const first = dayOf(start)
  if (start.isDate) {
    const days = [first]
    for (let day = addDays(first, 1); day < dayOf(end) && days.length < MAX_DAYS; day = addDays(day, 1)) days.push(day)
    return days.map((day) => ({ day, from: '', to: '' }))
  }
  const from = clock(start.toJSDate())
  const until = end.toJSDate()
  const last = dayKey(until.getTime())
  if (until <= start.toJSDate()) return [{ day: first, from, to: '' }]
  if (last === first) return [{ day: first, from, to: clock(until) }]
  const out = [{ day: first, from, to: '24:00' }]
  for (let day = addDays(first, 1); day < last && out.length < MAX_DAYS; day = addDays(day, 1)) out.push({ day, from: '', to: '' })
  return clock(until) === '00:00' ? out : [...out, { day: last, from: '00:00', to: clock(until) }]
}

export function parseCalendar(text: string, from: string, to: string, lessons = false): { name: string; events: FeedEvent[] } {
  const root = new ICAL.Component(ICAL.parse(text) as ConstructorParameters<typeof ICAL.Component>[0])
  if (root.name !== 'vcalendar') throw new Error('Kein Kalender')
  for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone)

  const events: FeedEvent[] = []
  const add = (event: ICAL.Event, start: ICAL.Time, end: ICAL.Time, id: string) => {
    const cancelled = String(event.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED'
    if (cancelled && !lessons) return
    const title = line(event.summary, TITLE) || '–'
    const place = line(event.location, PLACE)
    const note = line(event.description, NOTE)
    const exam = isTest(title, 'de') || isTest(title, 'en')
    slices(start, end).forEach((slice, n) => {
      if (slice.day < from || slice.day > to || events.length >= MAX_EVENTS) return
      const kind = exam ? 'exam' : lessons && slice.from ? 'lesson' : 'event'
      events.push({ id: `calendar:${id}${n ? `+${n}` : ''}`, ...slice, title, ...(place ? { place } : {}), ...(note ? { note } : {}), state: cancelled ? 'cancelled' : 'normal', kind })
    })
  }

  const groups = new Map<string, ICAL.Component[]>()
  root.getAllSubcomponents('vevent').forEach((component, n) => {
    const uid = String(component.getFirstPropertyValue('uid') ?? n)
    groups.set(uid, [...(groups.get(uid) ?? []), component])
  })
  for (const [uid, components] of groups) {
    try {
      const single = components.filter((c) => c.hasProperty('recurrence-id'))
      const replaced = new Set<string>()
      for (const component of single) {
        const event = new ICAL.Event(component, { exceptions: [] })
        replaced.add(moment(event.recurrenceId))
        add(event, event.startDate, event.endDate, `${uid}@${event.recurrenceId}`)
      }
      for (const component of components.filter((c) => !single.includes(c))) {
        const event = new ICAL.Event(component, { exceptions: single })
        if (!event.isRecurring()) {
          add(event, event.startDate, event.endDate, uid)
          continue
        }
        const steps = event.iterator()
        for (let n = 0; n < MAX_STEPS && events.length < MAX_EVENTS; n++) {
          const next = steps.next()
          if (!next || dayOf(next) > to) break
          const { item, startDate, endDate } = event.getOccurrenceDetails(next)
          if (!replaced.has(moment(next))) add(item, startDate, endDate, `${uid}@${next}`)
        }
      }
    } catch {
      continue
    }
  }
  return { name: line(root.getFirstPropertyValue('x-wr-calname'), PLACE), events: events.sort((a, b) => a.day.localeCompare(b.day) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)) }
}
