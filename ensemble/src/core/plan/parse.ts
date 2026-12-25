import { clockOf, DAY, dayOf, END, hhmm, lowerCase, MONTH, MONTHS, num, NUMBERS, PARTS, quarter, rx, shift, span, tidy, W, words, type Clock, type Part } from '../phrases'
import { ALL_DAYS, WEEKDAYS } from '../schedule'
import { dayKey } from '../time'
import type { DayPart, Settings } from '../types'
import { addDays, isDay, weekday, weekOf } from './days'
import { isTest } from './subjects'

export type Chip = 'day' | 'repeat' | 'until' | 'part' | 'time' | 'minutes' | 'test'

export interface Entry {
  title: string
  day: string | null
  repeat: number[] | null
  until: string | null
  part: DayPart | null
  time: string | null
  minutes: number | null
  kind: 'todo' | 'test'
  chips: Chip[]
  more: boolean
}

type Lang = Settings['language']
interface Facts {
  day: string
  repeat: number[]
  part: Part
  time: { clock: Clock; exact: boolean; typed: boolean }
  minutes: number
}
interface Hit<T extends keyof Facts = keyof Facts> {
  type: T
  value: Facts[T]
  lead?: string
  from: number
  to: number
}
type Fact = Omit<Hit, 'from' | 'to'> & { from?: number; to?: number }
interface Ctx {
  raw: string
  before: string
  after: string
  now: number
  today: string
}
type Rule = [RegExp, (m: RegExpExecArray, c: Ctx) => Fact | null | (Fact | null)[]]

const MASK: Record<keyof Facts, string> = { day: '\uE000', repeat: '\uE001', part: '\uE002', time: '\uE003', minutes: '\uE004' }
const PART_OF: Record<Part, DayPart> = { morning: 'morning', forenoon: 'morning', noon: 'afternoon', afternoon: 'afternoon', evening: 'evening', night: 'evening' }
const COUNTED = /(?:^|[^\p{L}])(?:seiten?|s|aufgaben?|nummern?|nr|kapitel|beispiele?|bsp|übung(?:en)?|lektion(?:en)?|punkte?|absatz|abschnitte?|teile?|fragen?|sätze|satz|vokabeln?|klassen?|gruppen?|raum|level|folgen?|staffel|band|version|p|no|pages?|chapters?|exercises?|tasks?|questions?|units?|lessons?)\.?\s*$/u
const HALVES: Record<string, number> = { anderthalb: 1.5, eineinhalb: 1.5, zweieinhalb: 2.5, dreieinhalb: 3.5, viereinhalb: 4.5 }
const TENS: Record<string, number> = { zwanzig: 20, dreißig: 30, vierzig: 40, twenty: 20, thirty: 30, forty: 40 }

const SPOKEN = words(NUMBERS).split('|').filter((w) => !/^(?:eine?[rm]?|an?)$/.test(w)).join('|')
const HOURS = '(?:h|std|stunden?|hours?|hrs?)\\.?'
const MINS = '(?:min|minuten?|minutes?|mins?)\\.?'
const PART = '(früh|morgen|vormittag|mittag|nachmittag|abend|nacht|morning|afternoon|evening|night)'
const ABOUT = '(?:(?:ca\\.?|circa|etwa|spätestens|about)\\s+)?'
const AT = `(?:um|gegen|at|by|around)\\s+${ABOUT}`
const TIME_LEAD = `(?:(?:um|gegen|ab|bis|at|by|around|until|till|from)\\s+${ABOUT})?`
const DAY_LEAD = '(?:(am|an|on|spätestens\\s+am|spätestens|bis\\s+zum|bis|ab\\s+dem|ab|für|noch|by|until|till|from|starting|for)\\s+)?'
const FOR = '(?:(?:für|for)\\s+)?'
const EXCEPT = '\\s*,?\\s*(?:außer|ausser|ohne|nur\\s+nicht|aber\\s+nicht|except(?:\\s+for)?|but\\s+not)\\s+(?:(?:am|an|on)\\s+)?'

const pad = (n: number) => String(n).padStart(2, '0')
const ahead = (c: Ctx, wd: number) => addDays(c.today, ((wd - weekday(c.today) + 6) % 7) + 1)
const inWeek = (c: Ctx, wd: number, weeks: number) => weekOf(addDays(c.today, 7 * weeks))[(wd + 6) % 7]
const names = (text: string) => [...new Set((text.match(/\p{L}+/gu) ?? []).flatMap((w) => dayOf(w) ?? dayOf(w.replace(/s$/, '')) ?? []))].sort((a, b) => a - b)

const day = (value: string | null, lead?: string): Fact | null => (value ? { type: 'day', value, lead } : null)
const repeat = (value: number[]): Fact => ({ type: 'repeat', value })
const part = (word: string): Fact => ({ type: 'part', value: PARTS[word] })
const minutes = (value: number): Fact | null => (value > 0 && value <= 720 ? { type: 'minutes', value: Math.round(value) } : null)

function time(clock: Clock | null, typed = false, exact = false): Fact | null {
  return clock && clock[0] < 24 ? { type: 'time', value: { clock, typed, exact } } : null
}

function clockTime(hour: string, minute?: string, suffix?: string): Fact | null {
  return time(clockOf(hour, minute, suffix), minute !== undefined, /^0/.test(hour) || /^[ap]/.test(suffix ?? ''))
}

function onDate(c: Ctx, d: number, m: number, year?: string): string | null {
  const first = year ? Number(year.length === 2 ? `20${year}` : year) : Number(c.today.slice(0, 4))
  for (let y = first; y < first + (year ? 1 : 5); y++) {
    const date = `${y}-${pad(m)}-${pad(d)}`
    if (isDay(date) && (year || date >= c.today)) return date
  }
  return null
}

function onDayOfMonth(c: Ctx, d: number): string | null {
  const [y, m] = c.today.split('-').map(Number)
  for (let i = m - 1; i < m + 11; i++) {
    const date = `${y + Math.floor(i / 12)}-${pad((i % 12) + 1)}-${pad(d)}`
    if (isDay(date) && date >= c.today) return date
  }
  return null
}

function range(m: RegExpExecArray, c: Ctx): (Fact | null)[] | null {
  const [, lead, h1, m1, s1, joint, h2, m2, s2] = m
  const said = !!(m1 || m2 || s1 || s2)
  if (/^(?:und|and)$/.test(joint) ? !/^(?:zwischen|between)$/.test(lead ?? '') : !said && (!lead || COUNTED.test(c.before))) return null
  const a = clockOf(h1, m1, s1)
  const b = clockOf(h2, m2, s2)
  if (!a || !b) return null
  const late = /^p/.test(s2 ?? '') && !/^[ap]/.test(s1 ?? '')
  if (late && a[0] + 12 <= b[0]) a[0] += 12
  let length = b[0] * 60 + b[1] - a[0] * 60 - a[1]
  while (length <= 0) length += 720
  if (length > (said ? 720 : 360)) return null
  return [time(a, m1 !== undefined, /^0/.test(h1) || /^[ap]/.test(s1 ?? '') || late), { ...minutes(length)!, from: 0, to: 0 }]
}

function later(m: RegExpExecArray, c: Ctx): Fact | null | (Fact | null)[] {
  const n = /halb|half/.test(m[1]) ? 0.5 : /viertel/.test(m[1]) ? 0.25 : num(m[1])
  if (/^(?:tag|day|w)/.test(m[2])) return Number.isInteger(n) ? day(addDays(c.today, n * (m[2].startsWith('w') ? 7 : 1))) : null
  const at = new Date(c.now + n * (m[2].startsWith('m') ? 60_000 : 3_600_000))
  return [day(dayKey(at.getTime())), { ...time([at.getHours(), at.getMinutes()], true, true)!, from: 0, to: 0 }]
}

function spokenQuarter(m: RegExpExecArray): Fact | null {
  const [kind, hour] = [m[1].replace(/\s+/g, ' '), num(m[2])]
  if (kind === 'viertel') return hour > 0 ? time([hour - 1, 15]) : null
  if (kind === 'half past') return time([hour, 30])
  return time(quarter(kind === 'quarter past' ? 'viertel nach' : kind, hour))
}

const repeated = (days: number[], except?: string): Fact | null => {
  const left = days.filter((d) => !except || !(/^w(?:oche|eek)/.test(except) ? [0, 6] : names(except)).includes(d))
  return left.length ? repeat(left) : null
}

function shortDay(m: RegExpExecArray, c: Ctx): Fact | null {
  const [whole, lead, word] = m
  const start = m.index + whole.lastIndexOf(word)
  const said = c.raw.slice(start, start + word.length)
  const noun = /^\s+\p{Lu}/u.test(c.raw.slice(m.index + whole.length))
  const [capital, first, marked] = [said !== word, start === 0, /^[\s,]*[\uE000-\uE004]/.test(c.after)]
  if (/(?:^|\s)(?:to|the|vom|von|letzte[nrs]?|last)\s+$/.test(c.before) || (word === 'fr' && whole.endsWith('.') && noun)) return null
  const ok = word === 'so' ? capital && (marked || !first || noun) : /^s(?:at|un)$/.test(word) ? marked || (capital && !first) : capital || first || marked || !c.after.trim()
  return lead || ok ? day(ahead(c, dayOf(word)), lead) : null
}

function rules(lang: Lang): Rule[] {
  const SHORT = lang === 'en' ? 'mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun' : 'mo|di|mi|do|fr|sa|so'
  const NAME = `(?:${DAY}|${SHORT})`
  const SURE = `(?:${DAY}|${SHORT.replace(/\|so$/, '')})`
  const LIST = `${NAME}s?${END}\\.?(?:(?:\\s*[,/+&]\\s*(?:(?:und|and)\\s+)?|\\s+(?:und|and|oder|or)\\s+)(?:(?:jeden|am|every|on)\\s+)?${NAME}s?${END}\\.?)*`
  const NOT = `(?:${EXCEPT}(wochenenden?|weekends?|${LIST}))?`
  const AM = lang === 'en' ? 'am|a\\.m\\.|' : ''
  const CLOCK = `(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*(uhr|${AM}pm|p\\.m\\.)${END})?`
  return [
    [rx(`\\b(?:(von|ab|zwischen|from|between)\\s+)?${CLOCK}\\s*(bis|und|to|and|until|till|-|–|—)\\s*${CLOCK}${END}`), range],
    [rx(`\\bin\\s+(einer\\s+halben|einer\\s+viertel|half\\s+an|\\d{1,3}|${words(NUMBERS)})\\s*(minuten?|min|mins|minutes?|stunden?|std|h|hours?|tag(?:en)?|days?|wochen?|weeks?)${END}`), later],
    [rx(`\\b${FOR}(\\d{1,2})h(\\d{2})${END}`), (m) => minutes(num(m[1]) * 60 + num(m[2]))],
    [rx(`\\b${FOR}(\\d{1,2}|eine|one|an)\\s*${HOURS}\\s*(?:(?:und|and)\\s+)?(\\d{1,2})\\s*${MINS}${END}`), (m) => minutes(num(m[1]) * 60 + num(m[2]))],
    [rx(`\\b${FOR}(?:(?:eine|a)\\s+)?(?:halbe\\s+stunde|half\\s+an\\s+hour|half\\s+hour)(?:\\s+(?:lang|of))?${END}`), () => minutes(30)],
    [rx(`\\b${FOR}(?:eine\\s+)?(dreiviertel|viertel)\\s*stunde(?:\\s+lang)?${END}`), (m) => minutes(m[1] === 'viertel' ? 15 : 45)],
    [rx(`\\b${FOR}(${words(HALVES)})\\s+stunden(?:\\s+lang)?${END}`), (m) => minutes(HALVES[m[1]] * 60)],
    [
      rx(`\\b(?<!(?:in|nach|seit|vor|alle|every|after|jede[nrs]?)\\s+)(?<![\\d/.,])(?:${FOR}${ABOUT})(\\d{1,2}[.,]\\d{1,2}|\\d{1,3}|${words({ ...TENS, ...NUMBERS })})\\s*(${HOURS}|${MINS})(?:\\s+(?:lang|of))?${END}`),
      (m) => minutes((TENS[m[1]] ?? (/[.,]/.test(m[1]) ? Number(m[1].replace(',', '.')) : num(m[1]))) * (m[2].startsWith('m') ? 1 : 60)),
    ],
    [rx(`\\b${TIME_LEAD}(halb|viertel\\s+nach|viertel\\s+vor|dreiviertel|viertel|half\\s+past|quarter\\s+past|quarter\\s+to)\\s+(\\d{1,2}|${SPOKEN})(?:\\s*uhr)?${END}`), spokenQuarter],
    [rx(`\\b${TIME_LEAD}(\\d{1,2})(?:[:.](\\d{2}))?\\s*uhr(?:\\s+([0-5]\\d)(?=\\s*(?:$|[^\\s\\p{L}\\p{N}])))?${END}`), (m) => clockTime(m[1], m[2] ?? m[3])],
    [rx(`\\b${AT}(${SPOKEN})(?:\\s+uhr)?${END}`), (m) => clockTime(m[1])],
    [rx(`\\b${TIME_LEAD}(\\d{1,2})(?::(\\d{2}))?\\s*(${AM}pm|p\\.m\\.)${END}`), (m) => clockTime(m[1], m[2], m[3])],
    [rx(`\\b${AT}(\\d{1,2})(?:[:.](\\d{2}))?(?!${W}|[.:,]\\d|\\s*(?:€|\\$|%|euro|prozent|percent|dollars?|cent|kg|km|punkte))`), (m) => clockTime(m[1], m[2])],
    [rx(`\\b${TIME_LEAD}(\\d{1,2}):(\\d{2})${END}`), (m) => clockTime(m[1], m[2])],
    [rx('\\b(?:at\\s+)?noon\\b'), () => time([12, 0])],
    [
      rx(`\\b${DAY_LEAD}(?:${NAME}\\.?,?\\s+)?(?:(?:den|dem)\\s+)?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})?(?!\\p{N})`),
      (m, c) => (COUNTED.test(c.before) ? null : day(onDate(c, num(m[2]), num(m[3]), m[4]), m[1])),
    ],
    [rx(`\\b(?:(am|bis\\s+zum|bis|ab\\s+dem|ab|den)\\s+|${NAME}\\.?,?\\s+(?:den\\s+)?)(\\d{1,2})\\.(\\d{1,2})(?![\\p{N}.:])`), (m, c) => day(onDate(c, num(m[2]), num(m[3])), m[1])],
    [
      rx(`\\b${DAY_LEAD}(?:${NAME}\\.?,?\\s+)?(?:(?:den|dem|the)\\s+)?(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?(?:\\s+(\\d{4}))?${END}`),
      (m, c) => day(onDate(c, num(m[2]), MONTHS[m[3]], m[4]), m[1]),
    ],
    [
      rx(`\\b${DAY_LEAD}(?:${NAME}\\.?,?\\s+)?${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${END}`),
      (m, c) => (lang === 'en' && (m[1] || !/^mar?|^may/.test(m[2]) || /\p{Lu}/u.test(c.raw.slice(m.index, m.index + m[0].length))) ? day(onDate(c, num(m[3]), MONTHS[m[2]], m[4]), m[1]) : null),
    ],
    [
      rx('\\b(am|bis\\s+zum|ab\\s+dem|on\\s+the|by\\s+the)\\s+(\\d{1,2})(?:\\.|st|nd|rd|th)(?!\\p{N}|\\s*(?:tag|schultag|stunde|woche|mal|advent|klasse|platz|stock|floor|grade|period|lesson|time))'),
      (m, c) => day(onDayOfMonth(c, num(m[2])), m[1]),
    ],
    [rx(`\\b(?:jeden|jede|every|each)\\s+${PART}${END}`), (m) => [{ ...repeat(ALL_DAYS), to: m[0].length - m[1].length }, { ...part(m[1]), from: m[0].length - m[1].length }]],
    [rx(`\\b(?:täglich|jeden\\s+tag|alle\\s+tage|every\\s+day|each\\s+day|daily)${END}${NOT}`), (m) => repeated(ALL_DAYS, m[1])],
    [
      rx(`\\b(?:werktags|wochentags|an\\s+(?:werktagen|wochentagen|schultagen)|jeden\\s+(?:werktag|wochentag|schultag)|unter\\s+der\\s+woche|(?:every|each)\\s+(?:weekday|school\\s+day)|on\\s+(?:weekdays|school\\s+days)|weekdays)${END}${NOT}`),
      (m) => repeated(WEEKDAYS, m[1]),
    ],
    [rx('\\b(?:an\\s+wochenenden|wochenends|jedes\\s+wochenende|(?:every|each)\\s+weekend|(?:(?:on|at)\\s+)?weekends)\\b'), () => repeat([0, 6])],
    [
      rx(`\\b(?:(?:von|from|jeden|every)\\s+)?(${NAME})s?\\.?\\s*(?:bis|-|–|—|through|thru|to|until)\\s*(${NAME})s?${END}\\.?${NOT}`),
      (m) => (dayOf(m[1]) === dayOf(m[2]) ? null : repeated(span(dayOf(m[1]), dayOf(m[2])), m[3])),
    ],
    [
      rx(`\\b(?:(jeden|jede\\s+woche|jede|every\\s+week|every|each|am|an|on)\\s+(?:(?:am|on)\\s+)?)?(${LIST})`),
      (m) => {
        const days = names(m[2])
        const often = /^(?:jede|every|each)/.test(m[1] ?? '') || /^\p{L}{5,}s$/u.test(m[2])
        return days.length > 1 || (often && days.length) ? repeat(days) : null
      },
    ],
    [
      rx(`\\b(?:(am|ab|bis|jeden)\\s+)?(${DAY})${PART}${END}`),
      (m, c) => [{ ...(m[1] === 'jeden' ? repeat([dayOf(m[2])]) : day(ahead(c, dayOf(m[2])), m[1])!), to: m[0].length - m[3].length }, { ...part(m[3]), from: m[0].length - m[3].length }],
    ],
    [rx(`(?<=(?:\\b(?:heute|übermorgen|today|tomorrow|${SURE})\\.?|${MASK.day}|${MASK.repeat})\\s+)${PART}${END}`), (m) => part(m[1])],
    [rx(`(?<=\\bmorgen\\s+)(früh|vormittag|mittag|nachmittag|abend|nacht)${END}`), (m) => part(m[1])],
    [rx(`\\bfrüh(?=\\s+${MASK.time})|(?<=${MASK.time}\\s+)früh${END}`), () => part('früh')],
    [rx('\\btonight\\b'), (_, c) => [day(c.today), { ...part('evening'), from: 0, to: 0 }]],
    [rx('\\bthis\\s+(morning|afternoon|evening)\\b'), (m, c) => [day(c.today), { ...part(m[1]), from: 0, to: 0 }]],
    [rx(`\\b(?:am|in\\s+der|gegen|in\\s+the|at)\\s+(?:(?:frühen|späten|early|late)\\s+)?${PART}${END}`), (m) => part(m[1])],
    [rx('\\b(morgens|vormittags|mittags|nachmittags|abends|nachts)\\b'), (m) => part(m[1])],
    [rx('(?<=\\S\\s+)(vormittag|nachmittag|abend)(?=\\s*$)'), (m) => part(m[1])],
    [rx('\\b(?:nach\\s+der\\s+(?:schule|arbeit)|after\\s+(?:school|work))\\b'), () => part('nachmittag')],
    [rx('\\b(?:vor\\s+der\\s+(?:schule|arbeit)|before\\s+(?:school|work))\\b'), () => part('morgens')],
    [rx(`\\b${DAY_LEAD}(?:heute|today)\\b`), (m, c) => day(c.today, m[1])],
    [rx(`\\b${DAY_LEAD}(?:übermorgen|(?:the\\s+)?day\\s+after\\s+tomorrow)\\b`), (m, c) => day(addDays(c.today, 2), m[1])],
    [rx(`\\b(?<!(?:guten|den|der|dem|einem|einen)\\s+)${DAY_LEAD}(?:morgen|tomorrow)\\b`), (m, c) => day(addDays(c.today, 1), m[1])],
    [
      rx(`\\b(?:(?:(über)?nächste[nr]?\\s+woche|next\\s+week)\\s+(?:(?:am|on)\\s+)?(${NAME})|(?:(?:am|on)\\s+)?(${SURE})\\.?\\s+(?:(?:in\\s+der\\s+)?(über)?nächste[nr]?\\s+woche|next\\s+week))${END}\\.?`),
      (m, c) => day(inWeek(c, dayOf(m[2] ?? m[3]), m[1] || m[4] ? 2 : 1)),
    ],
    [rx(`\\b(?:(bis|ab|by|until|from)\\s+)?(?:(?:zum|am|on)\\s+)?(?:(über)?nächste[nmrs]?|next)\\s+(${NAME})${END}\\.?`), (m, c) => day(inWeek(c, dayOf(m[3]), m[2] ? 2 : 1), m[1])],
    [rx('\\b(?:nächstes|next)\\s+(?:wochenende|weekend)\\b'), (_, c) => day(inWeek(c, 6, 1))],
    [rx('\\b(?:(?:am|übers|über\\s+das|on\\s+the|at\\s+the)\\s+(?:kommenden?\\s+)?|dieses\\s+|this\\s+)(?:wochenende|weekend|we)\\b'), (_, c) => day(addDays(c.today, (6 - weekday(c.today) + 7) % 7))],
    [rx('\\b(?:(?:in\\s+der\\s+)?(über)?nächste[nr]?\\s+woche|next\\s+week)\\b'), (m, c) => day(inWeek(c, 1, m[1] ? 2 : 1))],
    [
      rx(`\\b(?<!(?:vom|von|letzte[nrs]?|vergangene[nrs]?|seit|last|since)\\s+)${DAY_LEAD}(?:(?:kommende[nmr]?|diese[nmr]?|this|coming)\\s+)?(${DAY})${END}`),
      (m, c) => day(ahead(c, dayOf(m[2])), m[1]),
    ],
    [rx(`\\b(?:(am|an|on|bis\\s+zum|bis|ab|für|kommenden|diesen|this|by|until|till|from)\\s+)?(${SHORT})${END}\\.?`), shortDay],
  ]
}

const RULES: Record<Lang, Rule[]> = { de: rules('de'), en: rules('en') }

const LEADS = [
  /^(?:bitte\s+)?erinnere?\s+mich\s+(?:bitte\s+)?(?:daran,?\s+(?:dass\s+ich\s+)?|an\s+(?:(?:den|die|das|einen|eine|ein)\s+)?)?/i,
  /^(?:nicht\s+vergessen|vergiss\s+nicht|denk\s+(?:dran|daran)|to-?do)\s*[:,!–-]\s*/i,
  /^(?:ich|wir)\s+(?:muss|müssen|müsste|müssten|soll|sollen|sollte|sollten|will|wollen|möchte|möchten|werde|werden|gehe|geh|gehen)\s+(?:(?:noch|mal|unbedingt|dann|auch)\s+)*/i,
  /^(?:muss|soll|sollte|will|möchte|werde|gehe|geh)\s+ich\s+(?:(?:noch|mal|unbedingt|dann|auch)\s+)*/i,
  /^(?:ich\s+(?:habe?|schreibe?)|wir\s+(?:haben|schreiben)|(?:habe?|schreibe?)\s+ich|(?:haben|schreiben)\s+wir|ist)\s+(?:(?:noch|auch)\s+)?(?:(?:einen|eine|ein)\s+)?/i,
  /^(?:noch|mal|dann)\s+/i,
  /^(?:please\s+)?remind\s+me\s+(?:(?:to|about|of)\s+)?(?:the\s+)?/i,
  /^(?:don['’]?t|do\s+not)\s+forget\s+(?:(?:to|about)\s+)?(?:the\s+)?/i,
  /^(?:i|we)(?:\s+(?:have|need|want|got)|['’]ve\s+got)\s+to\s+/i,
  /^(?:i|we)\s+(?:must|should|will)\s+/i,
  /^(?:i|we)(?:\s+have|['’]ve\s+got)\s+(?:(?:an|a|my)\s+)?/i,
]

const EVENING = /(?<!\p{L})(?:abendessen|abendbrot|kino|konzert|theater|party|dinner|movies?|concert)(?!\p{L})/iu
const CHANGE = /(?<!\p{L})(?:verschoben|verschiebe?n?|verlegt|verlegen|umplanen|abgesagt|entfällt|fällt.*\saus|statt|moved?|postponed?|cancel(?:led|ed)?|reschedule|instead)(?!\p{L})|^(?:keine?[nr]?|no)\s/iu
const TIMES = '(?:\\d+\\s?(?:x|mal|times)|(?:ein|zwei|drei|vier|fünf)mal|once|twice|(?:two|three|four|five)\\s+times)'
const SPREAD = '(?:verteil|aufteil|spread|split)'
const PERIOD = '(?:woche|tage?|week|days?)'
const FOR_CLAUDE = new RegExp(
  [
    '\\?\\s*$',
    '\\S(?:,|\\s(?:und|and))\\s+(?:dann|danach|anschließend|then|afterwards)\\s+\\S',
    `(?<!\\p{L})${TIMES}\\s.*${PERIOD}(?!\\p{L})`,
    `(?<!\\p{L})(?:${PERIOD}(?!\\p{L}).*${SPREAD}|${SPREAD}.*${PERIOD}(?!\\p{L}))`,
    '^(?:(?:bitte|please)\\s+)?(?:kannst|könntest|hilf|plane?\\s+(?:mir|mein\\w*|den|die|das|my|me|the)|(?:can|could)\\s+you|help)(?!\\p{L})',
  ].join('|'),
  'iu',
)
const FULL_STOP = /(?<!(?:^|[^\p{L}])(?:\p{L}|usw|etc|bzw|evtl|ggf|str|nr|dr|ca))\.$/iu
const HOURS_OF: Record<Part, [number, number]> = { morning: [4, 12], forenoon: [5, 13], noon: [11, 15], afternoon: [12, 19], evening: [16, 24], night: [0, 24] }
const LONG = 300

function trim(title: string): string {
  const core = title.replace(/\s+(?:ist|sind|is|are)$/i, '')
  for (const lead of LEADS) {
    const rest = core.replace(lead, '')
    if (rest && rest !== core) return rest.charAt(0).toUpperCase() + rest.slice(1)
  }
  return core
}

function lowered(raw: string): string {
  const text = lowerCase(raw)
  if (raw === raw.toUpperCase()) return text
  return text.replace(/(?<!\p{L})sa(?!\p{L})/gu, (word, at: number) => (raw.slice(at, at + 2) === 'SA' && !/(?:^|\s)(?:am|bis|ab|jeden)\s+$/.test(text.slice(0, at)) && !(at === 0 && /^sa\.?\s*\d/.test(text)) ? 'SA' : word))
}

function read(raw: string, now: number, lang: Lang): Hit[] {
  const hits: Hit[] = []
  let text = lowered(raw)
  for (const [pattern, handle] of RULES[lang]) {
    for (const m of text.matchAll(pattern)) {
      const [start, end] = [m.index, m.index + m[0].length]
      const facts = [handle(m, { raw, before: text.slice(0, start), after: text.slice(end), now, today: dayKey(now) })].flat().filter((f) => f !== null)
      if (!facts.length) continue
      for (const f of facts) hits.push({ ...f, from: start + (f.from ?? 0), to: start + (f.to ?? m[0].length) })
      text = text.slice(0, start) + MASK[facts[0].type].repeat(m[0].length) + text.slice(end)
    }
  }
  return hits.sort((a, b) => a.from - b.from)
}

function settle({ clock, typed, exact }: Facts['time'], part: Part | null, title: string): string {
  const [h, m] = clock
  if (exact) return hhmm(clock)
  const usual = part ?? (EVENING.test(title) ? 'evening' : undefined)
  return hhmm(usual ? shift(clock, usual) : h <= (typed ? 5 : 6) ? [h + 12, m] : clock)
}

export function parseEntry(text: string, now: number, lang: Lang, ignore: Chip[] = [], shown: string | null = null): Entry {
  const raw = text.trim()
  const hits = raw.length > LONG ? [] : read(raw, now, lang)
  const spans: [number, number][] = []
  const chips: Chip[] = []
  let more = raw.length > LONG || CHANGE.test(raw) || FOR_CLAUDE.test(raw)

  function take<T extends keyof Facts>(type: T, chip: Chip = type, lead?: RegExp): Facts[T] | null {
    const found = hits.filter((h): h is Hit<T> => h.type === type && (!lead || lead.test(h.lead ?? '')))
    if (!found.length || ignore.includes(chip)) return null
    const key = JSON.stringify(found[0].value)
    for (const h of found) {
      if (JSON.stringify(h.value) !== key) more = true
      else if (h.to > h.from) spans.push([h.from - (type === 'time' ? (/\sso\s+$/.exec(raw.slice(0, h.from))?.[0].length ?? 0) : 0), h.to])
    }
    chips.push(chip)
    return found[0].value
  }

  const repeat = take('repeat')
  const from = repeat ? /^(?:ab|from|starting)/ : undefined
  const until = repeat ? take('day', 'until', /^(?:bis|by|until|till|spätestens)/) : null
  const day = take('day', 'day', from)
  if (repeat && hits.some((h) => h.type === 'day' && !h.lead)) more = true
  const part = take('part')
  const time = take('time')
  const minutes = take('minutes')
  const at = time && settle(time, part, tidy(raw, spans))
  if (at && part && (Number(at.slice(0, 2)) < HOURS_OF[part][0] || Number(at.slice(0, 2)) >= HOURS_OF[part][1])) more = true
  const named = trim(tidy(raw, spans)).replace(FULL_STOP, '')
  const title = /[^\p{P}\s]/u.test(named) ? named : raw
  const test = !repeat && !ignore.includes('test') && !!(day ?? shown) && isTest(title, lang)
  if (test) chips.push('test')
  return { title, day, repeat, until, part: part && PART_OF[part], time: at, minutes, kind: test ? 'test' : 'todo', chips, more }
}

export function linesOf(text: string): string[] {
  const lines = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•–]\s+|\[[ x]?\]\s*)+/i, '').trim()).filter(Boolean)
  const numbered = lines.length > 1 && lines.every((l) => /^\d+[.)]\s/.test(l))
  return numbered ? lines.map((l) => l.replace(/^\d+[.)]\s+/, '')) : lines
}

