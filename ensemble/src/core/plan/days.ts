const DAY = 86_400_000

const parts = (day: string) => day.split('-').map(Number) as [number, number, number]

function utc(day: string, shift = 0): number {
  const [y, m, d] = parts(day)
  return Date.UTC(y, m - 1, d + shift)
}

const text = (at: number) => new Date(at).toISOString().slice(0, 10)

export const isDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value)) && text(utc(value)) === value

export const addDays = (day: string, n: number): string => text(utc(day, n))

export const daysBetween = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / DAY)

export const weekday = (day: string): number => new Date(utc(day)).getUTCDay()

const monday = (day: string) => addDays(day, -((weekday(day) + 6) % 7))

export function daysFrom(day: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(day, i))
}

export const weekOf = (day: string): string[] => daysFrom(monday(day), 7)

export function monthGrid(day: string): string[] {
  const first = monday(`${day.slice(0, 7)}-01`)
  const [y, m] = parts(day)
  const last = text(Date.UTC(y, m, 0))
  return daysFrom(first, Math.ceil((daysBetween(first, last) + 1) / 7) * 7)
}

export function dateOf(day: string): Date {
  const [y, m, d] = parts(day)
  return new Date(y, m - 1, d)
}

export function graceEnd(day: string): number {
  const [y, m, d] = parts(day)
  return new Date(y, m - 1, d + 1, 12).getTime()
}
