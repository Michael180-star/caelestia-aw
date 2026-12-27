import { dayKey } from '../time'
import type { DayPart, FeedEvent, PlanItem, PlanSeries } from '../types'
import { addDays, daysBetween, daysFrom, isDay, weekday } from './days'
import { streakOf } from './streak'
import { examsBetween, holidayOn, inbox, overdue, progressOn, rowsOn, type Exam, type PlanRow, type PlanState, type School } from './view'

const SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const PART: Record<DayPart, string> = { morning: 'vormittags', afternoon: 'nachmittags', evening: 'abends' }
const DAYS = 7
const DAYS_MAX = 28
const LATER = 70
const FAR = 180
const STALE_MS = 2 * 86_400_000
const NOTE = 120

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (at: number) => `${pad(new Date(at).getHours())}:${pad(new Date(at).getMinutes())}`
type Part = string | number | false | undefined | null
const joined = (parts: Part[]) => parts.filter(Boolean).join(', ')
const brackets = (parts: Part[]) => (parts.some(Boolean) ? ` (${joined(parts)})` : '')

export function dayText(day: string, today: string): string {
  const [y, m, d] = day.split('-')
  return `${SHORT[weekday(day)]} ${d}.${m}.${Math.abs(daysBetween(today, day)) > FAR ? y : ''}`
}

export const dateText = (day: string, today: string) => dayText(day, today).slice(3)

export const timeText = (i: Pick<PlanItem, 'time' | 'part'>) => i.time ?? (i.part ? PART[i.part] : '')

export const whenText = (i: Pick<PlanItem, 'day' | 'time' | 'part'>, today: string) => [i.day ? dayText(i.day, today) : 'ohne Tag', timeText(i)].filter(Boolean).join(' ')

export const daysText = (days: number[]) => (days.length === 7 ? 'täglich' : [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => SHORT[d]).join(', '))

const note = (text?: string) => text && `Notiz: ${text.replace(/\s+/g, ' ').slice(0, NOTE)}`
const facts = (i: PlanItem | PlanSeries) => [i.minutes && `${i.minutes} min`, i.fixed && 'fest', i.kind === 'study' && 'Lernblock']

function itemLine(i: PlanItem): string {
  const time = i.day === null ? '' : timeText(i)
  return `- [${i.id}] ${time ? `${time}: ` : ''}${i.title}${brackets([...facts(i), i.doneAt !== null && 'erledigt', note(i.note)])}`
}

const examLine = (e: Exam, before = '') => `- ${before}${e.item ? `[${e.item}] ` : ''}Test: ${e.title}${brackets([e.note?.replace(/\s+/g, ' ').slice(0, NOTE), e.from])}`

function lessonsText(lessons: FeedEvent[]): string {
  const names = lessons.map((e) => e.title + (e.state === 'changed' ? brackets([`geändert${e.note ? `: ${e.note}` : ''}`]) : e.state === 'extra' ? ' (zusätzlich)' : ''))
  return names.filter((name, n) => name !== names[n - 1]).join(', ')
}

function schoolLine(school: School): string {
  const off = school.off.length ? `entfällt: ${lessonsText(school.off.map((e) => ({ ...e, state: 'normal' })))}` : ''
  if (!school.lessons.length) return `- Schule ${off}`
  return `- Schule ${school.from ? `${school.from}–${school.to}` : 'ganztags'}: ${lessonsText(school.lessons)}${off ? `; ${off}` : ''}`
}

const eventLine = (e: FeedEvent) => `- ${e.from ? `${e.from}${e.to ? `–${e.to}` : ''}` : 'ganztags'}: ${e.title}${brackets([e.place, 'aus dem Kalender'])}`

function rowLine(row: PlanRow): string {
  if (row.type === 'school') return schoolLine(row.school)
  if (row.type === 'event') return eventLine(row.event)
  return row.type === 'exam' ? examLine(row.exam) : itemLine(row.item)
}

function dayLines(s: PlanState, from: string, count: number, today: string): string[] {
  const out: string[] = []
  const empty: string[] = []
  const label = (day: string) => `${dayText(day, today)}${day === today ? ' (heute)' : ''}`
  const free = (day: string) => brackets([holidayOn(s, day)])
  const flush = () => {
    if (empty.length) out.push(`${label(empty[0])}${empty.length > 1 ? ` bis ${label(empty.at(-1)!)}` : ''}${free(empty[0])}: nichts eingetragen`)
    empty.length = 0
  }
  for (const day of daysFrom(from, count)) {
    const rows = rowsOn(s, day)
    if (empty.length && (rows.length || free(day) !== free(empty[0]))) flush()
    if (rows.length) out.push(`${label(day)}${free(day)}:`, ...rows.map(rowLine))
    else empty.push(day)
  }
  flush()
  return out
}

function seriesLine(x: PlanSeries, today: string): string {
  const time = timeText(x)
  return `- [${x.id}] ${x.title}: ${daysText(x.days)}${time ? ` ${time}` : ''}${brackets([...facts(x), x.from > today && `ab ${dateText(x.from, today)}`, x.until && `bis ${dateText(x.until, today)}`, note(x.note)])}`
}

function feedLines(s: PlanState, now: number, today: string): string[] {
  const feeds = Object.values(s.feeds).filter((f) => !f.off)
  if (!feeds.length) return ['Der Stundenplan ist nicht verbunden (Tagesplan, Zahnrad, WebUntis).']
  return feeds.filter((f) => now - f.fetchedAt > STALE_MS).map((f) => `Der ${f.id === 'untis' ? 'Stundenplan' : `Kalender „${f.name}“`} ist vom ${dateText(dayKey(f.fetchedAt), today)} und seither nicht aktualisiert.`)
}

function streakLine(s: PlanState, now: number, today: string): string {
  const streak = streakOf(s, now)
  const { done, total } = progressOn(s, today)
  const parts = [
    `Streak: ${streak.current} ${streak.current === 1 ? 'Tag' : 'Tage'}`,
    streak.shields && `${streak.shields} Streak-Schutz`,
    total && `heute ${done} von ${total} erledigt`,
    streak.pending && 'gestern fehlt noch etwas (bis 12 Uhr nachholbar)',
  ]
  return `${joined(parts)}.`
}

export function planText(s: PlanState, now: number, input: { days?: unknown; from?: unknown }, learning: string[] = []): string {
  const today = dayKey(now)
  const from = typeof input.from === 'string' && isDay(input.from) ? input.from : today
  const wanted = Math.round(Number(input.days ?? DAYS))
  const count = Number.isFinite(wanted) ? Math.min(DAYS_MAX, Math.max(1, wanted)) : DAYS
  const section = (title: string, lines: string[]) => (lines.length ? ['', `${title}:`, ...lines] : [])
  const running = Object.values(s.series).filter((x) => !x.deletedAt && (!x.until || x.until >= today)).sort((a, b) => a.createdAt - b.createdAt)
  return [
    `Jetzt ist ${SHORT[weekday(today)]} ${dateText(today, today)}${today.slice(0, 4)}, ${clock(now)}. In eckigen Klammern steht die Kennung für change_plan.`,
    '',
    ...dayLines(s, from, count, today),
    ...section('Danach', examsBetween(s, addDays(from, count), addDays(today, LATER)).map((e) => examLine(e, `${dayText(e.day, today)} `))),
    ...section('Ohne Tag', inbox(s).map(itemLine)),
    ...section('Liegengeblieben', overdue(s, now).map((i) => `- [${i.id}] ${i.title}${brackets([`von ${dayText(i.day!, today)}`, !!i.slips?.length && `schon ${i.slips.length}-mal verschoben`, ...facts(i), note(i.note)])}`)),
    ...section('Jede Woche', running.map((x) => seriesLine(x, today))),
    ...section('Lernen', learning.map((line) => `- ${line}`)),
    '',
    ...feedLines(s, now, today),
    streakLine(s, now, today),
  ].join('\n')
}
