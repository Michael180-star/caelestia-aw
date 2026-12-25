export type Clock = [number, number]
export type Part = 'morning' | 'forenoon' | 'noon' | 'afternoon' | 'evening' | 'night'

export const DAY_NAMES: Record<string, number> = {
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
}
export const DAY_SHORT: Record<string, number> = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 }
export const MONTHS: Record<string, number> = {
  januar: 1, jänner: 1, jan: 1, january: 1, februar: 2, feber: 2, feb: 2, february: 2, märz: 3, mär: 3, march: 3, mar: 3, april: 4, apr: 4, mai: 5, may: 5,
  juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11, dezember: 12, december: 12, dez: 12, dec: 12,
}
export const NUMBERS: Record<string, number> = {
  ein: 1, eine: 1, einer: 1, einem: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
}
export const MINUTE_UNITS: Record<string, number> = { min: 1, minute: 1, minuten: 1, minutes: 1, mins: 1, std: 60, stunde: 60, stunden: 60, hour: 60, hours: 60, hrs: 60 }
export const DAY_UNITS: Record<string, number> = { tag: 1, tagen: 1, day: 1, days: 1, woche: 7, wochen: 7, week: 7, weeks: 7 }
export const PARTS: Record<string, Part> = {
  morgen: 'morning', morgens: 'morning', früh: 'morning', morning: 'morning', vormittag: 'forenoon', vormittags: 'forenoon', mittag: 'noon', mittags: 'noon',
  nachmittag: 'afternoon', nachmittags: 'afternoon', afternoon: 'afternoon', abend: 'evening', abends: 'evening', evening: 'evening', nacht: 'night', nachts: 'night', night: 'night',
}

export const W = '[\\p{L}\\p{N}]'
export const END = `(?!${W})`
export const rx = (source: string) => new RegExp(source.replace(/\\b/g, `(?:(?<!${W})(?=${W})|(?<=${W})(?!${W}))`), 'gu')
export const words = (map: Record<string, number>) => Object.keys(map).sort((a, b) => b.length - a.length).join('|')
export const DAY = `(?:${words(DAY_NAMES)})`
export const SHORT = `(?:${words(DAY_SHORT)})`
export const MONTH = `(${words(MONTHS)})`
export const NUM = `(\\d{1,2}|${words(NUMBERS)})`
export const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(uhr|am|pm|a\\.m\\.|p\\.m\\.)?'
export const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : (NUMBERS[s] ?? NaN))
export const hhmm = ([h, m]: Clock) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
export const addDays = (day: Date, n: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + n)
export const dayOf = (word: string) => DAY_NAMES[word] ?? DAY_SHORT[word]

export const lowerCase = (text: string) => [...text].map((ch) => (ch.toLowerCase().length === ch.length ? ch.toLowerCase() : ch)).join('')

export function clockOf(hour: string, minute = '0', suffix = ''): Clock | null {
  let h = num(hour)
  const m = Number(minute)
  if (/^[ap]/.test(suffix)) {
    if (!(h >= 1 && h <= 12)) return null
    h = (h % 12) + (suffix.startsWith('p') ? 12 : 0)
  }
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? [h, m] : null
}

export function quarter(kind: string, hour: number): Clock | null {
  if (!(hour >= 1 && hour <= 24)) return null
  if (kind === 'halb') return [hour - 1, 30]
  if (kind.endsWith('nach')) return hour < 24 ? [hour, 15] : null
  return [hour - 1, 45]
}

export function shift([h, m]: Clock, part?: Part): Clock {
  if ((part === 'afternoon' || part === 'evening') && h < 12) return [h + 12, m]
  if (part === 'noon' && h < 5) return [h + 12, m]
  if (part === 'night' && h >= 7 && h < 12) return [h + 12, m]
  return [h, m]
}

export function span(from: number, to: number): number[] {
  const days = [from]
  let d = from
  while (d !== to) {
    d = (d + 1) % 7
    days.push(d)
  }
  return days.sort((a, b) => a - b)
}

export function tidy(text: string, spans: [number, number][]): string {
  let out = ''
  let pos = 0
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    out += `${text.slice(pos, a)} `
    pos = b
  }
  const s = `${out}${text.slice(pos)}`
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/ ([,.;:!?])/g, '$1')
    .replace(/^[ ,.;:!?\-–—]*\n*/, '')
    .replace(/[\s,;:\-–—]+$/, '')
    .replace(/^(?:und|and)\s+/i, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
