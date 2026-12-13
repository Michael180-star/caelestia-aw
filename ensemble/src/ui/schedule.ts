import { ALL_DAYS, WEEKDAYS } from '../core/schedule'
import type { Schedule, Settings } from '../core/types'
import type { Translate } from '../i18n'

export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

const locale = (lang: Settings['language']) => (lang === 'de' ? 'de-AT' : 'en-US')
const same = (a: number[], b: number[]) => a.length === b.length && b.every((d) => a.includes(d))

export function dayShort(day: number, lang: Settings['language']): string {
  return new Intl.DateTimeFormat(locale(lang), { weekday: 'short' }).format(new Date(2026, 10, 1 + day)).replace('.', '')
}

function daysText(days: number[], t: Translate, lang: Settings['language']): string {
  if (same(days, ALL_DAYS)) return t('days.all')
  if (same(days, WEEKDAYS)) return t('days.weekdays')
  if (same(days, [0, 6])) return t('days.weekend')
  return WEEK_ORDER.filter((d) => days.includes(d))
    .map((d) => dayShort(d, lang))
    .join(', ')
}

export function describeSchedule(s: Schedule, t: Translate, lang: Settings['language']): string {
  if (s.type === 'once') return new Intl.DateTimeFormat(locale(lang), { dateStyle: 'medium', timeStyle: 'short' }).format(s.at)
  if (s.type === 'daily') return `${daysText(s.days, t, lang)} · ${s.time}`
  return `${t('schedule.everyHours', { n: s.everyHours })} · ${s.from}–${s.to} · ${daysText(s.days, t, lang)}`
}

export function toLocalInput(at: number): string {
  const d = new Date(at)
  return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
