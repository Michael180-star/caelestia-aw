import { ALL_DAYS, WEEKDAYS } from '../core/schedule'
import type { Schedule, Settings } from '../core/types'
import type { Translate } from '../i18n'
import { clockTime } from './format'

type Lang = Settings['language']
export type Kind = 'daily' | 'weekdays' | 'weekly' | 'interval' | 'once'

export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
export const KINDS: Kind[] = ['daily', 'weekdays', 'weekly', 'interval', 'once']

export const locale = (lang: Lang) => (lang === 'de' ? 'de-AT' : 'en-US')
const same = (a: number[], b: number[]) => a.length === b.length && b.every((d) => a.includes(d))
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const pad = (n: number) => String(n).padStart(2, '0')

function weekday(day: number, lang: Lang, width: 'short' | 'long'): string {
  return new Intl.DateTimeFormat(locale(lang), { weekday: width }).format(new Date(2026, 10, 1 + day)).replace('.', '')
}

export function dayShort(day: number, lang: Lang): string {
  return weekday(day, lang, 'short')
}

export function clock(hhmm: string, lang: Lang): string {
  const [h, m] = hhmm.split(':').map(Number)
  return clockTime(new Date(2026, 0, 1, h || 0, m || 0).getTime(), lang)
}

export function daysPhrase(days: number[], t: Translate, lang: Lang): string {
  if (same(days, ALL_DAYS)) return t('days.all')
  if (same(days, WEEKDAYS)) return t('days.weekdays')
  if (same(days, [0, 6])) return t('days.weekend')
  if (days.length === 1) return t('days.one', { day: weekday(days[0], lang, 'long') })
  return new Intl.ListFormat(locale(lang), { type: 'conjunction' }).format(WEEK_ORDER.filter((d) => days.includes(d)).map((d) => dayShort(d, lang)))
}

function daysApart(at: number, now: number): number {
  return Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
}

function date(at: number, now: number, lang: Lang, withWeekday: boolean): string {
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear() ? 'numeric' : undefined
  return new Intl.DateTimeFormat(locale(lang), { weekday: withWeekday ? 'short' : undefined, day: 'numeric', month: 'numeric', year }).format(at).replace(/^(\p{L}+)\./u, '$1')
}

export function scheduleSentence(s: Schedule, now: number, t: Translate, lang: Lang): string {
  if (s.type === 'once') {
    const apart = daysApart(s.at, now)
    const when = apart === 0 ? t('day.today') : apart === 1 ? t('day.tomorrow') : t('when.date', { date: date(s.at, now, lang, true) })
    return capital(t('when.at', { when, time: clockTime(s.at, lang) }))
  }
  if (s.type === 'daily') return capital(t('when.at', { when: daysPhrase(s.days, t, lang), time: clock(s.time, lang) }))
  const every = t(s.everyHours === 1 ? 'when.hourly' : 'when.every', { n: s.everyHours, from: clock(s.from, lang), to: clock(s.to, lang) })
  return capital(same(s.days, ALL_DAYS) ? every : t('when.everyOn', { every, days: daysPhrase(s.days, t, lang) }))
}

export function dayTime(at: number, now: number, t: Translate, lang: Lang): string {
  const apart = daysApart(at, now)
  const words: Record<number, string> = { [-1]: t('day.yesterday'), 0: t('day.today'), 1: t('day.tomorrow') }
  const day = words[apart] ?? (Math.abs(apart) < 7 ? dayShort(new Date(at).getDay(), lang) : date(at, now, lang, false))
  return `${day} ${clockTime(at, lang)}`
}

export function kindOf(s: Schedule): Kind {
  if (s.type !== 'daily') return s.type
  return same(s.days, ALL_DAYS) ? 'daily' : same(s.days, WEEKDAYS) ? 'weekdays' : 'weekly'
}

export function withKind(s: Schedule, kind: Kind, now: number): Schedule {
  const time = s.type === 'daily' ? s.time : s.type === 'interval' ? s.from : `${pad(new Date(s.at).getHours())}:${pad(new Date(s.at).getMinutes())}`
  const days = s.type === 'once' ? [new Date(s.at).getDay()] : s.days
  if (kind === 'daily') return { type: 'daily', time, days: ALL_DAYS }
  if (kind === 'weekdays') return { type: 'daily', time, days: WEEKDAYS }
  if (kind === 'weekly') return { type: 'daily', time, days: same(days, ALL_DAYS) ? [new Date(now).getDay()] : days }
  if (kind === 'interval') return s.type === 'interval' ? s : { type: 'interval', everyHours: 2, from: '09:00', to: '18:00', days: s.type === 'once' ? ALL_DAYS : days }
  if (s.type === 'once') return s
  const [h, m] = time.split(':').map(Number)
  const today = new Date(now)
  const at = (plus: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + plus, h, m).getTime()
  return { type: 'once', at: at(0) > now ? at(0) : at(1) }
}

export function toLocalInput(at: number): string {
  const d = new Date(at)
  return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
