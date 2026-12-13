import type { Schedule } from './types'

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const WEEKDAYS = [1, 2, 3, 4, 5]

function hm(value: string): [number, number] {
  const [h, m] = value.split(':').map(Number)
  return [h || 0, m || 0]
}

function minutes(value: string): number {
  const [h, m] = hm(value)
  return h * 60 + m
}

function intervalHours(s: Extract<Schedule, { type: 'interval' }>): number[] {
  const from = minutes(s.from)
  const span = (minutes(s.to) - from + 1440) % 1440 || 1439
  const step = Math.max(1, Math.round(s.everyHours)) * 60
  const hours: number[] = []
  for (let offset = 0; offset <= span; offset += step) hours.push(Math.floor((from + offset) / 60) % 24)
  return hours.sort((a, b) => a - b)
}

function candidates(s: Exclude<Schedule, { type: 'once' }>, day: Date): number[] {
  if (!s.days.includes(day.getDay())) return []
  const at = (h: number, m: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime()
  if (s.type === 'daily') return [at(...hm(s.time))]
  return intervalHours(s).map((h) => at(h, minutes(s.from) % 60))
}

function scan(s: Schedule, from: number, direction: 1 | -1, accept: (t: number) => boolean): number | null {
  if (s.type === 'once') return accept(s.at) ? s.at : null
  const start = new Date(from)
  for (let i = 0; i <= 8; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * direction)
    const times = candidates(s, day)
    const hit = direction === 1 ? times.find(accept) : times.reverse().find(accept)
    if (hit !== undefined) return hit
  }
  return null
}

export function nextRun(s: Schedule, after: number): number | null {
  return scan(s, after, 1, (t) => t > after)
}

export function previousRun(s: Schedule, atOrBefore: number): number | null {
  return scan(s, atOrBefore, -1, (t) => t <= atOrBefore)
}

function cronDays(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  if (sorted.length === 7) return '*'
  const parts: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : `${sorted[i]}`)
    i = j + 1
  }
  return parts.join(',')
}

function wallClock(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value)
  return { month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') }
}

export function toCron(s: Schedule, timeZone: string): string {
  if (s.type === 'daily') {
    const [h, m] = hm(s.time)
    return `${m} ${h} * * ${cronDays(s.days)}`
  }
  if (s.type === 'interval') return `${minutes(s.from) % 60} ${intervalHours(s).join(',')} * * ${cronDays(s.days)}`
  const w = wallClock(s.at, timeZone)
  return `${w.minute} ${w.hour} ${w.day} ${w.month} *`
}
