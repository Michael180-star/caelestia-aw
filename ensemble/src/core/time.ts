const pad = (n: number) => String(n).padStart(2, '0')

export function dayKey(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function monthKey(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export function nextMidnight(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
}

export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10)

export function nextUtcMidnight(at: number): number {
  const d = new Date(at)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

export function nextMonthStart(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
}

export function inQuietHours(from: string, to: string, at: number): boolean {
  const d = new Date(at)
  const minutes = d.getHours() * 60 + d.getMinutes()
  const [start, end] = [from, to].map((t) => {
    const [h, m] = t.split(':').map(Number)
    return h * 60 + m
  })
  if (start === end) return false
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end
}
