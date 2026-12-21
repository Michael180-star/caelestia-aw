import { ALL_DAYS, WEEKDAYS } from './schedule'
import type { Schedule, Settings } from './types'

export interface ParsedRoutine {
  prompt: string
  schedule: Schedule | null
  understood: boolean
}

type Clock = [number, number]
type Part = 'morning' | 'forenoon' | 'noon' | 'afternoon' | 'evening' | 'night'
type Verdict = 'ok' | 'skip' | 'refuse'

interface Ctx {
  lower: string
  lang: Settings['language']
  now: number
  today: Date
}

interface Found {
  days?: number[]
  except?: number[]
  until?: boolean
  daily?: boolean
  weekly?: boolean
  weekday?: number
  part?: Part
  time?: Clock
  fixed?: boolean
  every?: number
  from?: Clock
  to?: Clock
  day?: Date
  at?: number
}

type Rule = [RegExp, (m: RegExpExecArray, f: Found, c: Ctx) => Verdict]

const PART_CLOCK: Record<Part, Clock> = { morning: [7, 0], forenoon: [10, 0], noon: [12, 0], afternoon: [15, 0], evening: [19, 0], night: [22, 0] }
const PARTS: Record<string, Part> = {
  morgen: 'morning', morgens: 'morning', früh: 'morning', morning: 'morning', vormittag: 'forenoon', vormittags: 'forenoon', mittag: 'noon', mittags: 'noon',
  nachmittag: 'afternoon', nachmittags: 'afternoon', afternoon: 'afternoon', abend: 'evening', abends: 'evening', evening: 'evening', nacht: 'night', nachts: 'night', night: 'night',
}
const DAY_NAMES: Record<string, number> = {
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
}
const DAY_SHORT: Record<string, number> = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 }
const MONTHS: Record<string, number> = {
  januar: 1, jänner: 1, jan: 1, january: 1, februar: 2, feber: 2, feb: 2, february: 2, märz: 3, mär: 3, march: 3, mar: 3, april: 4, apr: 4, mai: 5, may: 5,
  juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11, dezember: 12, december: 12, dez: 12, dec: 12,
}
const NUMBERS: Record<string, number> = {
  ein: 1, eine: 1, einer: 1, einem: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
}
const MINUTE_UNITS: Record<string, number> = { min: 1, minute: 1, minuten: 1, minutes: 1, mins: 1, std: 60, stunde: 60, stunden: 60, hour: 60, hours: 60, hrs: 60 }
const DAY_UNITS: Record<string, number> = { tag: 1, tagen: 1, day: 1, days: 1, woche: 7, wochen: 7, week: 7, weeks: 7 }

const W = '[\\p{L}\\p{N}]'
const END = `(?!${W})`
const rx = (source: string) => new RegExp(source.replace(/\\b/g, `(?:(?<!${W})(?=${W})|(?<=${W})(?!${W}))`), 'gu')
const words = (map: Record<string, number>) => Object.keys(map).sort((a, b) => b.length - a.length).join('|')
const DAY = `(?:${words(DAY_NAMES)})`
const SHORT = `(?:${words(DAY_SHORT)})`
const MONTH = `(${words(MONTHS)})`
const NUM = `(\\d{1,2}|${words(NUMBERS)})`
const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(uhr|am|pm|a\\.m\\.|p\\.m\\.)?'
const SOON = /^\s*(?:um\s+(?:\d|halb|viertel|dreiviertel)|gegen\s+\d|\d{1,2}(?:[:.]\d{2})?\s*uhr|\d{1,2}:\d{2}|at\s+(?:\d|noon|midnight))/u

const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : (NUMBERS[s] ?? NaN))
const hhmm = ([h, m]: Clock) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
const addDays = (day: Date, n: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + n)
const recurring = (f: Found) => !!(f.days || f.daily || f.weekly)
const both = (...verdicts: Verdict[]): Verdict => (verdicts.includes('refuse') ? 'refuse' : 'ok')
const dayOf = (word: string) => DAY_NAMES[word] ?? DAY_SHORT[word]

function put<K extends keyof Found>(f: Found, key: K, value: Found[K] | null): Verdict {
  if (value === null || value === undefined || (typeof value === 'number' && Number.isNaN(value))) return 'refuse'
  if (f[key] !== undefined && JSON.stringify(f[key]) !== JSON.stringify(value)) return 'refuse'
  f[key] = value
  return 'ok'
}

function clockOf(hour: string, minute = '0', suffix = ''): Clock | null {
  let h = num(hour)
  const m = Number(minute)
  if (/^[ap]/.test(suffix)) {
    if (!(h >= 1 && h <= 12)) return null
    h = (h % 12) + (suffix.startsWith('p') ? 12 : 0)
  }
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? [h, m] : null
}

function setTime(f: Found, clock: Clock | null, fixed = false): Verdict {
  if (fixed) f.fixed = true
  return put(f, 'time', clock)
}

function quarter(kind: string, hour: number): Clock | null {
  if (!(hour >= 1 && hour <= 24)) return null
  if (kind === 'halb') return [hour - 1, 30]
  if (kind.endsWith('nach')) return hour < 24 ? [hour, 15] : null
  return [hour - 1, 45]
}

function span(from: number, to: number): number[] {
  const days = [from]
  let d = from
  while (d !== to) {
    d = (d + 1) % 7
    days.push(d)
  }
  return days.sort((a, b) => a - b)
}

function dayList(m: RegExpExecArray, f: Found): Verdict {
  const names = (m[2].match(/\p{L}+/gu) ?? []).filter((w) => !['jeden', 'every', 'und', 'and'].includes(w))
  const days = [...new Set(names.map((w) => DAY_NAMES[w] ?? DAY_NAMES[w.slice(0, -1)]))].sort((a, b) => a - b)
  const recur = ['jeden', 'jede', 'every', 'each'].includes(m[1]) || days.length > 1 || names.some((w) => !(w in DAY_NAMES))
  if (!recur && recurring(f)) return 'skip'
  return both(recur ? put(f, 'days', days) : put(f, 'weekday', days[0]), m[3] ? put(f, 'part', PARTS[m[3]]) : 'ok')
}

function hours(f: Found, a: string[], b: string[]): Verdict {
  if (f.every === undefined) return 'skip'
  const from = clockOf(a[0], a[1], a[2])
  const to = clockOf(b[0], b[1], b[2])
  if (from && to && !a[2] && !b[2] && to[0] < from[0] && to[0] < 12) to[0] += 12
  return both(put(f, 'from', from), put(f, 'to', to))
}

function today(m: RegExpExecArray, f: Found, c: Ctx): Verdict {
  const part = m[1] === 'tonight' ? 'evening' : PARTS[m[2]]
  if (!part && !SOON.test(c.lower.slice(m.index + m[0].length))) return 'skip'
  return both(put(f, 'day', c.today), part ? put(f, 'part', part) : 'ok')
}

function date(f: Found, c: Ctx, day: number, month: number, year?: string): Verdict {
  const exact = (y: number) => {
    const d = new Date(y, month - 1, day)
    return d.getMonth() === month - 1 && d.getDate() === day ? d : null
  }
  const given = year ? Number(year) + (year.length === 2 ? 2000 : 0) : null
  const first = exact(given ?? c.today.getFullYear())
  return put(f, 'day', !given && first && first < c.today ? exact(c.today.getFullYear() + 1) : first)
}

function relative(m: RegExpExecArray, f: Found, c: Ctx): Verdict {
  const n = /halb|half/.test(m[1]) ? 0.5 : num(m[1])
  const minutes = MINUTE_UNITS[m[2]]
  if (minutes) return put(f, 'at', Math.round(c.now / 60_000 + n * minutes) * 60_000)
  const days = n * DAY_UNITS[m[2]]
  return Number.isInteger(days) ? put(f, 'day', addDays(c.today, days)) : 'refuse'
}

const soon = (f: Found, apply: () => Verdict): Verdict => (recurring(f) ? 'skip' : apply())

function except(m: RegExpExecArray, f: Found): Verdict {
  const group = m[1]
  if (/^(?:feiertag|ferien|schulferien|urlaub|public|holiday|vacation|school)/.test(group)) return 'refuse'
  if (/^(?:wochenende|weekend)/.test(group)) return put(f, 'except', [0, 6])
  if (/^(?:werktag|wochentag|weekday)/.test(group)) return put(f, 'except', WEEKDAYS)
  const days = (group.match(/\p{L}+/gu) ?? []).map((w) => DAY_NAMES[w] ?? DAY_NAMES[w.replace(/(?:en|s)$/, '')]).filter((d) => d !== undefined)
  return put(f, 'except', [...new Set(days)].sort((a, b) => a - b))
}

const NOT = '(?:außer|ausser|ohne|nur\\s+nicht|aber\\s+nicht|jedoch\\s+nicht|nicht|except(?:\\s+for)?|but\\s+not|excluding|not)'
const NOT_DAYS = `${DAY}(?:en|s)?(?:(?:\\s*,\\s*|\\s*,?\\s+(?:und|and|oder|or|&)\\s+|\\s*\\/\\s*)${DAY}(?:en|s)?)*`
const NOT_GROUP = `(wochenenden?|weekends?|werktag(?:s|en|e)?|wochentag(?:s|en|e)?|weekdays?|${NOT_DAYS}|feiertag(?:s|en|e)?|schulferien|ferien|urlaub|(?:public\\s+)?holidays?|vacations?|school\\s+holidays)`
const UNTIL = `(?:bis|until|till)\\s+(?:(?:zum|zur|zu\\s+den|zu|in\\s+den|in\\s+die|to\\s+the|the)\\s+)?(?:ende|end|anfang|beginning|mitte|middle|monatsende|jahresende|weihnachten|ostern|silvester|neujahr|pfingsten|christmas|easter|new\\s+year|(?:sommer|winter|oster|weihnachts|herbst|semester|schul)?ferien|schulschluss|holidays|vacation|sommer|winter|frühling|herbst|summer|spring|fall|autumn|${MONTH})`

const RULES: Rule[] = [
  [rx(`\\b${NOT}\\s+(?:(?:am|an|den|dem|in\\s+den|in\\s+der|während\\s+der|on\\s+the|on|at|in|during|the)\\s+)?${NOT_GROUP}${END}`), except],
  [rx(`\\b${UNTIL}${END}`), (_, f) => ((f.until = true), 'skip')],
  [rx(`\\b(?:alle|every)\\s+${NUM}\\s+(?:stunden|stunde|hours|hour)\\b`), (m, f) => put(f, 'every', num(m[1]))],
  [rx('\\b(?:stündlich|jede\\s+stunde|every\\s+hour|hourly)\\b'), (_, f) => put(f, 'every', 1)],
  [rx('\\b(?:jeden|jede|every|each)\\s+(morgen|vormittag|mittag|nachmittag|abend|nacht|morning|afternoon|evening|night)\\b'), (m, f) => ((f.daily = true), put(f, 'part', PARTS[m[1]]))],
  [rx('\\b(?:täglich|jeden\\s+tag|alle\\s+tage|every\\s+day|each\\s+day|daily)\\b'), (_, f) => ((f.daily = true), 'ok')],
  [rx('\\b(?:werktags|wochentags|an\\s+werktagen|an\\s+wochentagen|jeden\\s+werktag|jeden\\s+wochentag|unter\\s+der\\s+woche|every\\s+weekday|each\\s+weekday|on\\s+weekdays|weekdays)\\b'), (_, f) => put(f, 'days', WEEKDAYS)],
  [rx('\\b(?:am\\s+wochenende|an\\s+wochenenden|wochenends|jedes\\s+wochenende|every\\s+weekend|each\\s+weekend|on\\s+weekends|at\\s+weekends|weekends)\\b'), (_, f) => put(f, 'days', [0, 6])],
  [rx('\\b(?:wöchentlich|jede\\s+woche|einmal\\s+(?:pro|die|in\\s+der)\\s+woche|weekly|every\\s+week|once\\s+a\\s+week)\\b'), (_, f) => ((f.weekly = true), 'ok')],
  [rx(`\\b(?:von\\s+|from\\s+|jeden\\s+|every\\s+)?(${DAY}|${SHORT})s?\\.?\\s*(?:bis|-|–|—|through|thru|to|until)\\s*(${DAY}|${SHORT})s?\\.?${END}`), (m, f) => put(f, 'days', span(dayOf(m[1]), dayOf(m[2])))],
  [
    rx(`\\b(?:(jeden|jede|every|each|am|an|on|this|next|nächsten|nächster|kommenden|diesen|diesem)\\s+)?(${DAY}s?(?:(?:\\s*,\\s*|\\s*,?\\s+(?:und|and|&)\\s+|\\s*\\/\\s*)(?:jeden\\s+|every\\s+)?${DAY}s?)*)(?:\\s*(morgens?|vormittags?|mittags?|nachmittags?|abends?|nachts?|früh|morning|afternoon|evening|night))?${END}`),
    dayList,
  ],
  [rx('\\b(?:am|in\\s+the)\\s+(morgen|vormittag|mittag|nachmittag|abend|morning|afternoon|evening)\\b'), (m, f) => put(f, 'part', PARTS[m[1]])],
  [rx(`\\b(?:von|zwischen|from|between)\\s+${CLOCK}\\s*(?:bis|und|to|and|until|till|-|–|—)\\s*${CLOCK}${END}`), (m, f) => hours(f, [m[1], m[2], m[3]], [m[4], m[5], m[6]])],
  [rx('\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:-|–|—|bis)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*uhr\\b'), (m, f) => hours(f, [m[1], m[2]], [m[3], m[4]])],
  [rx(`\\b(?:ab|from|starting\\s+at)\\s+${CLOCK}${END}`), (m, f) => (f.every === undefined ? 'skip' : put(f, 'from', clockOf(m[1], m[2], m[3])))],
  [rx(`\\b(?:bis|until|till)\\s+${CLOCK}${END}`), (m, f) => (f.every === undefined ? 'skip' : put(f, 'to', clockOf(m[1], m[2], m[3])))],
  [rx('\\b(heute|today|tonight)(?:\\s+(früh|morgen|vormittag|mittag|nachmittag|abend|nacht|morning|afternoon|evening|night))?\\b'), today],
  [rx('\\bthis\\s+(morning|afternoon|evening)\\b'), (m, f, c) => both(put(f, 'day', c.today), put(f, 'part', PARTS[m[1]]))],
  [rx(`\\b(?:um\\s+|gegen\\s+)?(halb|viertel\\s+nach|viertel\\s+vor|dreiviertel)\\s+${NUM}(?:\\s*uhr)?${END}`), (m, f) => setTime(f, quarter(m[1].replace(/\s+/g, ' '), num(m[2])))],
  [rx(`\\b(?:um\\s+|gegen\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*uhr(?:\\s+(\\d{2}))?${END}`), (m, f) => setTime(f, clockOf(m[1], m[2] ?? m[3]))],
  [rx(`\\b(?:um|gegen)\\s+(${words(NUMBERS)})\\s+uhr${END}`), (m, f) => setTime(f, clockOf(m[1]))],
  [rx(`\\b(?:um|gegen)\\s+(\\d{1,2})(?:[:.](\\d{2}))?(?!${W}|[.:]\\d)`), (m, f) => setTime(f, clockOf(m[1], m[2]))],
  [rx(`\\bat\\s+(\\d{1,2})(?::(\\d{2}))?(?:\\s*(am|pm|a\\.m\\.|p\\.m\\.))?${END}`), (m, f) => setTime(f, clockOf(m[1], m[2], m[3]), !!m[3])],
  [rx(`\\b(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)${END}`), (m, f, c) => (m[3] === 'am' && c.lang !== 'en' ? 'skip' : setTime(f, clockOf(m[1], m[2], m[3]), true))],
  [rx('\\b(?:at\\s+)?noon\\b'), (_, f) => setTime(f, [12, 0], true)],
  [rx('\\b(?:um\\s+|at\\s+)?(?:mitternacht|midnight)\\b'), (_, f) => setTime(f, [0, 0], true)],
  [rx(`\\b(\\d{1,2}):(\\d{2})${END}`), (m, f) => setTime(f, clockOf(m[1], m[2]))],
  [rx('\\b(?:(?:am|on|den)\\s+)?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})?(?!\\p{N})'), (m, f, c) => date(f, c, num(m[1]), num(m[2]), m[3])],
  [rx('\\bam\\s+(\\d{1,2})\\.(\\d{1,2})(?![\\p{N}.:])'), (m, f, c) => date(f, c, num(m[1]), num(m[2]))],
  [rx(`\\b(?:(?:am|on|den)\\s+)?(?:the\\s+)?(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?(?:\\s+(\\d{4}))?${END}`), (m, f, c) => date(f, c, num(m[1]), MONTHS[m[2]], m[3])],
  [rx(`\\b(?:on\\s+)?${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${END}`), (m, f, c) => date(f, c, num(m[2]), MONTHS[m[1]], m[3])],
  [rx(`\\bin\\s+(einer\\s+halben|einem\\s+halben|half\\s+an|a\\s+half|\\d{1,2}|${words(NUMBERS)})\\s*(${words({ ...MINUTE_UNITS, ...DAY_UNITS })})\\b`), relative],
  [rx('\\b(morgens|vormittags|mittags|nachmittags|abends|nachts)\\b'), (m, f) => put(f, 'part', PARTS[m[1]])],
  [rx('\\b(?:at\\s+night|in\\s+der\\s+nacht)\\b'), (_, f) => put(f, 'part', 'night')],
  [rx('\\b(?:übermorgen|day\\s+after\\s+tomorrow)\\b'), (_, f, c) => soon(f, () => put(f, 'day', addDays(c.today, 2)))],
  [rx('\\b(?:morgen|tomorrow)\\s*(früh|vormittag|mittag|nachmittag|abend|nacht|morning|afternoon|evening|night)\\b'), (m, f, c) => soon(f, () => both(put(f, 'day', addDays(c.today, 1)), put(f, 'part', PARTS[m[1]])))],
  [rx('\\b(?<!(?:für|von|bis|ab|seit|guten|for|of|until|till|from)\\s+)(?:morgen|tomorrow)\\b'), (_, f, c) => soon(f, () => put(f, 'day', addDays(c.today, 1)))],
]

const LEFTOVERS = [
  rx('\\b(?:jede[nrs]?|alle|every|each|pro|per)\\s+(?:\\d+\\.?|erste[nrs]?|zweite[nrs]?|dritte[nrs]?|vierte[nrs]?|letzte[nrs]?|andere[nrs]?|halbe[nrs]?|other|first|second|third|fourth|last)(?!\\p{L})'),
  rx('\\b(?:jede[nrs]?|alle|every|each|pro|per)\\s+(?:\\p{L}+\\s+)?(?:minuten?|stunden?|tage?n?|wochen?|monate?n?|jahre?n?|minutes?|hours?|days?|weeks?|months?|years?)\\b'),
  rx('\\b(?:monatlich|jährlich|halbjährlich|vierteljährlich|zweiwöchentlich|wöchentlich|täglich|stündlich|werktags|monthly|yearly|annually|quarterly|biweekly|fortnightly|weekly|daily|hourly|zweimal|dreimal|mehrmals|twice)\\b'),
  rx('\\b\\d{1,2}(?:[:.]\\d{2})?\\s*(?:uhr|h|am|pm)\\b'),
  rx('\\b(?:um|at|gegen)\\s+(?:\\d|halb|viertel|dreiviertel|noon|midnight|mitternacht)'),
  rx('\\b\\d{1,2}[:.]\\d{2}\\b'),
  rx('\\b\\d{1,2}\\/\\d{1,2}\\b'),
  rx(`\\b(?:außer|ausser|except|excluding)\\s+(?:(?:am|an|on)\\s+)?${SHORT}\\.?(?!\\p{L})`),
]

function shift([h, m]: Clock, part?: Part): Clock {
  if ((part === 'afternoon' || part === 'evening') && h < 12) return [h + 12, m]
  if (part === 'noon' && h < 5) return [h + 12, m]
  if (part === 'night' && h >= 7 && h < 12) return [h + 12, m]
  return [h, m]
}

function build(f: Found, c: Ctx): Schedule | null | false {
  const clock = f.time ? shift(f.time, f.fixed ? undefined : f.part) : f.part ? PART_CLOCK[f.part] : null
  const days = (f.days ?? (f.weekly ? [c.today.getDay()] : ALL_DAYS)).filter((d) => !f.except?.includes(d))
  const repeat = recurring(f) || !!f.except
  if (!days.length || (f.until && repeat)) return false
  if (f.every !== undefined) {
    if (f.time || f.part || f.day || f.at !== undefined || f.weekday !== undefined || f.every < 1 || f.every > 12) return false
    return { type: 'interval', everyHours: f.every, from: hhmm(f.from ?? [9, 0]), to: hhmm(f.to ?? [18, 0]), days }
  }
  if (f.at !== undefined || f.day || f.weekday !== undefined) {
    if (repeat) return false
    if (f.at !== undefined) return f.day || f.weekday !== undefined || clock ? false : { type: 'once', at: f.at }
    const [h, m] = clock ?? [9, 0]
    if (f.day) return f.weekday === undefined || f.day.getDay() === f.weekday ? { type: 'once', at: new Date(f.day.getFullYear(), f.day.getMonth(), f.day.getDate(), h, m).getTime() } : false
    const ahead = (f.weekday! - c.today.getDay() + 7) % 7
    const at = (n: number) => new Date(c.today.getFullYear(), c.today.getMonth(), c.today.getDate() + n, h, m).getTime()
    return { type: 'once', at: at(ahead) > c.now ? at(ahead) : at(ahead + 7) }
  }
  if (!repeat && !clock) return null
  return { type: 'daily', time: hhmm(clock ?? [9, 0]), days }
}

function tidy(text: string, spans: [number, number][]): string {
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

export function parseRoutine(text: string, now: number, lang: Settings['language']): ParsedRoutine {
  const input = text.trim()
  const lower = [...input].map((ch) => (ch.toLowerCase().length === ch.length ? ch.toLowerCase() : ch)).join('')
  const refused: ParsedRoutine = { prompt: input, schedule: null, understood: false }
  const c: Ctx = { lower, lang, now, today: new Date(new Date(now).setHours(0, 0, 0, 0)) }
  const f: Found = {}
  const spans: [number, number][] = []
  let work = lower
  for (const [pattern, handle] of RULES) {
    for (const m of work.matchAll(pattern)) {
      const verdict = handle(m, f, c)
      if (verdict === 'refuse') return refused
      if (verdict === 'skip') continue
      spans.push([m.index, m.index + m[0].length])
      work = work.slice(0, m.index) + ' '.repeat(m[0].length) + work.slice(m.index + m[0].length)
    }
  }
  if (LEFTOVERS.some((pattern) => work.search(pattern) !== -1)) return refused
  const schedule = build(f, c)
  return schedule === false ? refused : { prompt: spans.length ? tidy(input, spans) : input, schedule, understood: true }
}
