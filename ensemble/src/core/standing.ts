import { stateText, type GptState } from './cloud/chatgpt'

const DAYS = 7
const CLOCK = /^Jetzt ist [^,]+, \d\d:\d\d\. /
const ASKS = /\bsteht\b[^.!?\n]*\ban\b/i
const WORDS = [
  'heute?', 'heutigen?', '(über)?morgen', 'morgige[nrs]?', '(vor)?gestern', '(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)s?', 'wochen?', 'wochenendes?', 'nächsten?',
  '(ver|ein|um)?plan(e|en|st|t|ung|ungen|s)?', '(ein|um|ver)?geplant', 'pläne', '(tages|wochen|stunden|lern)plan', 'kalender', 'termin(e|en|s)?', 'verschieb(e|en|st|t)?', 'verschoben', 'erinner(e|n|st|t|ung|ungen)?',
  'tests?', 'schularbeit(en)?', 'klausur(en)?', 'prüfung(en)?', 'hausaufgaben?', 'hausübung(en)?', 'aufgaben?', 'todos?', 'lern(e|en|st|t)?', 'gelernt', 'lernblöcke?n?', 'streaks?', 'routinen?',
  'today', 'tonight', 'tomorrow', 'yesterday', 'weeks?', 'weekends?', 'weekly', '(mon|tues|wednes|thurs|fri|satur|sun)days?', 'plans?', 'planned', 'planning', 'schedules?', 'scheduled', 'calendar', 'appointments?', 'remind(er|ers)?', 'exams?', 'homework', 'tasks?', 'study', 'studying', 'routines?', 'agenda',
]
const WORD = new RegExp(`^(${WORDS.join('|')})$`)

export const needsStanding = (text: string) => ASKS.test(text) || text.toLowerCase().split(/[^a-zäöüß]+/).some((word) => WORD.test(word))

export const standing = (s: GptState, now: number, o: { days?: number; learning?: string[] } = {}) => stateText(s, now, o.learning, o.days ?? DAYS).replace(CLOCK, '')
