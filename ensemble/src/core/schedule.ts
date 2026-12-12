import type { Schedule } from './types'

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const WEEKDAYS = [1, 2, 3, 4, 5]

function hm(value: string): [number, number] {
  const [h, m] = value.split(':').map(Number)
  return [h || 0, m || 0]
}

function candidates(s: Exclude<Schedule, { type: 'once' }>, day: Date): number[] {
  if (!s.days.includes(day.getDay())) return []
  const at = (h: number, m: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime()
  if (s.type === 'daily') return [at(...hm(s.time))]
  const [fh, fm] = hm(s.from)
  const [th, tm] = hm(s.to)
  const step = Math.max(1, Math.round(s.everyHours))
  const out: number[] = []
  for (let h = fh; h * 60 + fm <= th * 60 + tm; h += step) out.push(at(h, fm))
  return out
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

export function toCron(s: Schedule): string {
  if (s.type === 'daily') {
    const [h, m] = hm(s.time)
    return `${m} ${h} * * ${cronDays(s.days)}`
  }
  if (s.type === 'interval') {
    const [fh, fm] = hm(s.from)
    const [th] = hm(s.to)
    return `${fm} ${fh}-${th}/${Math.max(1, Math.round(s.everyHours))} * * ${cronDays(s.days)}`
  }
  const d = new Date(s.at)
  return `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} *`
}
