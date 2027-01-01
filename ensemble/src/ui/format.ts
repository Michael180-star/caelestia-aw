import type { Settings } from '../core/types'

type Lang = Settings['language']

const locale = (lang: Lang) => (lang === 'de' ? 'de-AT' : 'en-US')
const DAY = 86_400_000

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

const daysAgo = (at: number, now: number) => Math.round((startOfDay(now) - startOfDay(at)) / DAY)

export function clockTime(at: number, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { hour: 'numeric', minute: '2-digit' }).format(at).replace(/\s([AP])M$/, (_, p: string) => ` ${p.toLowerCase()}m`)
}

export function stamp(at: number, now: number, lang: Lang, words: { yesterday: string }): string {
  const days = daysAgo(at, now)
  const time = clockTime(at, lang)
  if (days === 0) return time
  if (days === 1) return `${words.yesterday}, ${time}`
  if (days < 7) return `${new Intl.DateTimeFormat(locale(lang), { weekday: 'long' }).format(at)}, ${time}`
  return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(at)
}

export function dayName(at: number, now: number, lang: Lang, words: { today: string; yesterday: string }): string {
  const days = daysAgo(at, now)
  if (days === 0) return words.today
  if (days === 1) return words.yesterday
  return new Intl.DateTimeFormat(locale(lang), { weekday: 'long', day: 'numeric', month: 'long' }).format(at)
}

export function dayMonth(at: number, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'long' }).format(at)
}

export function dayShort(at: number, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { weekday: 'short' }).format(at)
}

export function relative(at: number, now: number, lang: Lang): string {
  const rtf = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' })
  const minutes = Math.round((at - now) / 60_000)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}

export function usd(amount: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang), { style: 'currency', currency: 'USD' }).format(amount)
}

export function amount(n: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang), { maximumSignificantDigits: 3, notation: n >= 1_000_000 ? 'compact' : 'standard' }).format(n)
}

export function fileSize(bytes: number, lang: Lang): string {
  const mb = bytes / 1_000_000
  if (mb < 1) return `${bytes && Math.max(1, Math.round(bytes / 1000))} KB`
  return `${new Intl.NumberFormat(locale(lang), { maximumFractionDigits: mb < 10 ? 1 : 0 }).format(mb)} MB`
}

export function titleFrom(text: string): string {
  const words = text.trim().split(/\s+/)
  const title = words.slice(0, 7).join(' ').replace(/[.,;:!?]+$/, '')
  return words.length > 7 ? `${title}…` : title
}
