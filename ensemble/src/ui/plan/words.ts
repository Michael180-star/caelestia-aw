import { dateOf, daysBetween, weekOf } from '../../core/plan/days'
import type { Chip, Entry } from '../../core/plan/parse'
import { MILESTONES, type DayMark, type Streak } from '../../core/plan/streak'
import { minutesOf, type Exam, type PlanRow, type School } from '../../core/plan/view'
import type { DayPart, FeedEvent, PlanItem, Settings } from '../../core/types'
import type { Key, Translate } from '../../i18n'
import { capital, clock, daysPhrase, locale } from '../schedule'
import type { Added } from './entry'

type Lang = Settings['language']
export interface Heading {
  title: string
  date: string
}

const FAR = 180
const BREAK = 20
const NEAR: Record<number, Key> = { [-1]: 'day.yesterday', 0: 'day.today', 1: 'day.tomorrow' }
const PART: Record<DayPart, Key> = { morning: 'plan.morning', afternoon: 'plan.afternoon', evening: 'plan.evening' }

const format = (day: string, today: string, lang: Lang, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale(lang), { ...how, year: Math.abs(daysBetween(today, day)) > FAR ? 'numeric' : undefined }).format(dateOf(day))
export const longDate = (day: string, today: string, lang: Lang) => format(day, today, lang, { day: 'numeric', month: 'long' })
const relative = (n: number, unit: 'day' | 'week', lang: Lang) => new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' }).format(n, unit)
const near = (day: string, today: string): Key | undefined => NEAR[daysBetween(today, day)]
const spaced = (text: string) => text.trim().replace(/\s+/g, ' ')
const tight = (text: string) => text.replaceAll(' ', '\u00a0')

export const timeLabel = clock
export const partLabel = (part: DayPart, t: Translate) => t(PART[part])
export const repeatLabel = (days: number[], t: Translate, lang: Lang) => capital(daysPhrase(days, t, lang))
export const weekdayName = (day: string, lang: Lang) => new Intl.DateTimeFormat(locale(lang), { weekday: 'long' }).format(dateOf(day))

export function minutesLabel(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}

export function dayDate(day: string, today: string, lang: Lang): string {
  return format(day, today, lang, { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(/^(\p{L}+)\./u, '$1')
}

export function dayWord(day: string, today: string, t: Translate, lang: Lang): string {
  const key = near(day, today)
  return key ? t(key) : dayDate(day, today, lang)
}

export function onDay(day: string, today: string, t: Translate, lang: Lang): string {
  const word = dayWord(day, today, t, lang)
  return near(day, today) ? word : t('when.date', { date: word })
}

export const dayLabel = (day: string, today: string, t: Translate, lang: Lang) => capital(dayWord(day, today, t, lang))

export function dayTitle(day: string, today: string, t: Translate, lang: Lang): Heading {
  const key = near(day, today)
  if (!key) return { title: weekdayName(day, lang), date: longDate(day, today, lang) }
  return { title: capital(t(key)), date: format(day, today, lang, { weekday: 'long', day: 'numeric', month: 'long' }) }
}

export function weekTitle(day: string, today: string, t: Translate, lang: Lang): Heading {
  const [first, , , , , , last] = weekOf(day)
  const weeks = daysBetween(weekOf(today)[0], first) / 7
  const month = first.slice(0, 7) === last.slice(0, 7)
  const number = (d: string) => String(Number(d.slice(8)))
  const from = month && lang === 'de' ? `${number(first)}.` : longDate(first, today, lang)
  const range = t('plan.range', { from, to: month && lang === 'en' ? number(last) : longDate(last, today, lang) })
  const words = capital(relative(weeks, 'week', lang))
  return Math.abs(weeks) > 1 ? { title: range, date: words } : { title: words, date: range }
}

export function chipsOf(e: Entry, today: string, t: Translate, lang: Lang): { chip: Chip; label: string }[] {
  const label: Record<Chip, () => string> = {
    day: () => (e.repeat ? t('plan.since', { day: dayWord(e.day!, today, t, lang) }) : dayLabel(e.day!, today, t, lang)),
    until: () => t('plan.until', { day: dayWord(e.until!, today, t, lang) }),
    repeat: () => repeatLabel(e.repeat!, t, lang),
    part: () => partLabel(e.part!, t),
    time: () => timeLabel(e.time!, lang),
    minutes: () => minutesLabel(e.minutes!),
    test: () => t('plan.test'),
  }
  return e.chips.map((chip) => ({ chip, label: label[chip]() }))
}

export function addedText({ items, series }: Added, shown: string | null, today: string, t: Translate, lang: Lang): string | null {
  const [item, only] = [items[0], items.length + series.length === 1]
  if (!item && !series.length) return null
  if (shown && !series.length && items.every((i) => i.day === shown)) return null
  if (!only) return t('plan.addedMany', { n: items.length + series.length })
  if (!item) return t('plan.addedWeekly', { title: series[0].title })
  return item.day ? t('plan.added', { title: item.title, day: onDay(item.day, today, t, lang) }) : t('plan.addedInbox', { title: item.title })
}

export const markLabel = (mark: DayMark, progress: { done: number; total: number }, t: Translate) => (mark ? t(`plan.mark.${mark}`, progress) : '')

export function overdueTitle(items: PlanItem[], today: string, t: Translate): string {
  return t(items.every((i) => i.day && daysBetween(i.day, today) === 1) ? 'plan.fromYesterday' : 'plan.leftOver')
}

export function factsOf(i: PlanItem, today: string, t: Translate, lang: Lang): string {
  const exam = i.kind === 'study' && i.examDay
  const near = exam && daysBetween(today, exam) <= 1
  return [i.minutes && tight(minutesLabel(i.minutes)), exam && t(near ? 'plan.forTestNear' : 'plan.forTest', { day: tight(dayWord(exam, today, t, lang)) }), i.note && spaced(i.note)].filter(Boolean).join(', ')
}

export function gutters(rows: PlanRow[], t: Translate, lang: Lang): string[] {
  let last = ''
  const label = (row: PlanRow): string => {
    if (row.type === 'item') return row.item.time ? timeLabel(row.item.time, lang) : row.item.part ? partLabel(row.item.part, t) : last && t('plan.anytime')
    const { from } = row.type === 'school' ? row.school : row.type === 'event' ? row.event : row.exam
    return from ? timeLabel(from, lang) : row.type === 'exam' ? '' : t('plan.allDay')
  }
  return rows.map((row) => {
    const now = label(row)
    if (!now || now === last) return ''
    last = now
    return now
  })
}

export const examLine = (exam: Exam, today: string, lang: Lang) => `${exam.title} ${relative(daysBetween(today, exam.day), 'day', lang)}`

export function lessonBlocks(lessons: FeedEvent[]): FeedEvent[] {
  const blocks: FeedEvent[] = []
  for (const next of [...lessons].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))) {
    const last = blocks.at(-1)
    const gap = last && last.to && next.from ? minutesOf(next.from) - minutesOf(last.to) : Infinity
    const same = last && last.title === next.title && last.place === next.place && last.state === next.state && last.note === next.note
    if (last && same && gap >= 0 && gap <= BREAK) blocks[blocks.length - 1] = { ...last, to: next.to }
    else blocks.push(next)
  }
  return blocks
}

function offWords(school: School, t: Translate): string {
  const names = new Set(school.off.map((e) => e.title))
  return names.size === 1 ? t('plan.lessonOff', { title: [...names][0] }) : names.size ? t('plan.lessonsOff', { n: school.off.length }) : ''
}

export function schoolWords(school: School, t: Translate, lang: Lang): { title: string; sub: string } {
  if (!school.lessons.length) return { title: t('plan.schoolOff'), sub: '' }
  return { title: t('plan.school'), sub: [school.to && t('plan.schoolUntil', { time: timeLabel(school.to, lang) }), offWords(school, t)].filter(Boolean).join(', ') }
}

export function weekLine(row: PlanRow, t: Translate, lang: Lang): { title: string; sub: string } {
  const span = (from: string, to: string) => (from && to ? t('plan.range', { from: timeLabel(from, lang), to: timeLabel(to, lang) }) : from && timeLabel(from, lang))
  const line = (title: string, ...facts: (string | null | undefined)[]) => ({ title, sub: facts.filter(Boolean).join(', ') })
  if (row.type === 'item') {
    const { title, time, part, minutes } = row.item
    return line(title, time ? timeLabel(time, lang) : part && partLabel(part, t), minutes ? tight(minutesLabel(minutes)) : null)
  }
  if (row.type === 'exam') return line(row.exam.title, span(row.exam.from, ''))
  if (row.type === 'event') return line(row.event.title, span(row.event.from, row.event.to), row.event.place)
  const { title, sub } = schoolWords(row.school, t, lang)
  return line(title, sub && span(row.school.from, row.school.to), sub && offWords(row.school, t))
}

export const streakTitle = (days: number, t: Translate) => t(days === 0 ? 'streak.begin' : days === 1 ? 'streak.day' : 'streak.days', { n: days })

export function streakWords(streak: Streak, progress: { done: number; total: number }, t: Translate): { title: string; line: string } {
  const today = streak.today === 'open' ? t('streak.open', progress) : t(streak.today === 'kept' ? 'streak.kept' : 'streak.free')
  return { title: streakTitle(streak.current, t), line: streak.pending ? t('streak.pending') : today }
}

export function streakNext({ current, best, next, today }: Streak, t: Translate): string {
  if (current === 0) return t(today === 'open' ? 'streak.beginOpen' : 'streak.beginFree')
  const n = next - current
  const fresh = next > best && MILESTONES.includes(next)
  if (n > 1) return t(fresh ? 'streak.leftNew' : 'streak.left', { n, next })
  return t(!fresh ? 'streak.leftOne' : today === 'open' ? 'streak.leftToday' : 'streak.leftNewOne', { next })
}
