import type { RawRequest, RawResponse } from '../../platform/types'
import { addDays, isDay, weekOf } from '../plan/days'
import { isTest, sameSubject } from '../plan/subjects'
import { dayKey } from '../time'
import type { Feed, FeedEvent } from '../types'
import { line, NOTE, PLACE, TITLE } from './clean'
import { fromBase32, totp } from './totp'

export type Send = (req: RawRequest) => Promise<RawResponse>
export type Reason = 'login' | 'locked' | 'school' | 'many' | 'denied' | 'busy' | 'offline' | 'broken'

export interface School {
  server: string
  school: string
  name: string
  address: string
}

export interface SchoolLogin {
  server: string
  school: string
  name: string
  user: string
  password?: string
  key?: string
}

export type SchoolData = Pick<Feed, 'name' | 'events' | 'holidays'>

export class UntisError extends Error {
  constructor(
    readonly reason: Reason,
    detail = '',
  ) {
    super(detail || reason)
  }
}

class SessionGone extends Error {}

type Json = Record<string, unknown>
type Names = { type?: string; shortName?: string; longName?: string }
interface Entry {
  type?: string
  status?: string
  name?: string | null
  duration?: { start?: string; end?: string }
  texts?: { text?: string }[]
  lessonText?: string | null
  lessonInfo?: string | null
  substitutionText?: string | null
  notesAll?: string | null
  [position: string]: unknown
}

const SEARCH = 'https://mobile.webuntis.com/ms/schoolquery2'
const SERVER = /^(?:[a-z0-9-]+\.)+webuntis\.com$/i
const LESSON_WEEKS = 5
const EXAM_WEEKS = 10
const PAUSES = [2000, 8000]
const LOGIN_ERRORS: Record<number, Reason> = { [-8504]: 'login', [-8520]: 'login', [-8521]: 'login', [-8509]: 'locked', [-8511]: 'locked', [-8522]: 'locked', [-8998]: 'locked', [-8500]: 'school' }
const TOO_MANY = -6003

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const object = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {})
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
const compact = (day: string) => day.replaceAll('-', '')

function dayOf(value: unknown): string | null {
  const text = String(value ?? '')
  const day = /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : text.slice(0, 10)
  return isDay(day) ? day : null
}

function clock(value: unknown): string {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n < 2400 ? `${String(Math.floor(n / 100)).padStart(2, '0')}:${String(n % 100).padStart(2, '0')}` : ''
}

async function ask(send: Send, req: RawRequest, sleep: typeof wait | null): Promise<RawResponse> {
  for (let n = 0; ; n++) {
    const res = await send(req).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))))
    const away = res instanceof Error
    if (!away && res.status !== 429 && res.status < 500) return res
    if (!sleep || n === PAUSES.length) throw new UntisError(away ? 'offline' : 'busy', away ? res.message : `HTTP ${res.status}`)
    await sleep(PAUSES[n])
  }
}

function parse(res: RawResponse): Json {
  try {
    return object(JSON.parse(res.text))
  } catch {
    throw new UntisError('broken', `HTTP ${res.status}`)
  }
}

const rpc = (url: string, method: string, params: unknown, headers: Record<string, string> = {}): RawRequest => ({
  url,
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
  body: JSON.stringify({ id: '1', method, params, jsonrpc: '2.0' }),
})

export async function findSchools(send: Send, text: string): Promise<School[]> {
  const link = /(?:^|\/\/|\s)((?:[a-z0-9-]+\.)+webuntis\.com)\/\S*[?&]school=([^&#\s]+)/i.exec(text)
  if (link) {
    const school = decodeURIComponent(link[2].replaceAll('+', ' '))
    return [{ server: link[1].toLowerCase(), school, name: school, address: link[1].toLowerCase() }]
  }
  const body = parse(await ask(send, rpc(SEARCH, 'searchSchool', [{ search: text.trim() }]), null))
  const error = object(body.error)
  if (body.error) throw new UntisError(error.code === TOO_MANY ? 'many' : 'broken', String(error.message))
  return list<Json>(object(body.result).schools).flatMap((s) => {
    const server = String(s.server)
    return SERVER.test(server) ? [{ server, school: String(s.loginName), name: line(s.displayName, TITLE), address: line(s.address, TITLE) }] : []
  })
}

export function readSchoolCode(text: string): SchoolLogin | null {
  const query = /^untis:\/\/setschool\/?\?(\S+)$/i.exec(text.trim())
  if (!query) return null
  const at = new URLSearchParams(query[1])
  const server = (at.get('url') ?? '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase()
  const school = at.get('school')
  const user = at.get('user')
  const key = at.get('key')
  if (!SERVER.test(server) || !school || !user || !key || !fromBase32(key)) return null
  return { server, school, name: school, user, key }
}

export async function fetchSchool(send: Send, login: SchoolLogin, now: number, sleep = wait): Promise<SchoolData> {
  if (!SERVER.test(login.server)) throw new UntisError('school', login.server)
  try {
    return await visit(send, login, now, sleep, false)
  } catch (err) {
    if (!(err instanceof SessionGone)) throw err
  }
  return visit(send, login, now, sleep, true).catch((err: unknown) => {
    throw err instanceof SessionGone ? new UntisError('broken', err.message) : err
  })
}

async function visit(send: Send, login: SchoolLogin, now: number, sleep: typeof wait, last: boolean): Promise<SchoolData> {
  const base = `https://${login.server}/WebUntis`
  const at = `school=${encodeURIComponent(login.school)}`
  const cookies = new Map<string, string>()
  const headers = (): Record<string, string> => (cookies.size ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') } : {})
  const call = async (req: RawRequest) => {
    const res = await ask(send, { ...req, headers: { ...req.headers, ...headers() } }, sleep)
    for (const cookie of res.cookies) {
      const pair = /^\s*([^=;\s]+)=([^;]*)/.exec(cookie)
      if (pair) cookies.set(pair[1], pair[2].trim())
    }
    return res
  }

  const signIn = async (): Promise<unknown> => {
    const req = login.key
      ? rpc(`${base}/jsonrpc_intern.do?m=getUserData2017&${at}&v=i2.2`, 'getUserData2017', [{ auth: { clientTime: now, user: login.user, otp: await totp(login.key, now) } }])
      : rpc(`${base}/jsonrpc.do?${at}`, 'authenticate', { user: login.user, password: login.password, client: 'Ensemble' })
    const body = parse(await call(req))
    const error = object(body.error)
    if (body.error) throw new UntisError(LOGIN_ERRORS[Number(error.code)] ?? 'denied', `${error.message} (${error.code})`)
    const result = object(body.result)
    if (!cookies.has('JSESSIONID') && result.sessionId) cookies.set('JSESSIONID', String(result.sessionId))
    return result.personId ?? object(result.userData).elemId
  }

  let person = await signIn()
  try {
    const token = await call({ url: `${base}/api/token/new`, method: 'GET', headers: {} })
    if (token.status !== 200 || !/^eyJ[\w.-]+$/.test(token.text.trim())) throw new SessionGone(`token ${token.status}`)
    const access: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${token.text.trim()}` }
    const tenant = cookies.get('Tenant-Id')?.replaceAll('"', '')
    if (tenant) access['Tenant-Id'] = tenant
    const get = async (path: string, query: Record<string, string> = {}): Promise<Json> => {
      const res = await call({ url: `${base}${path}?${new URLSearchParams(query)}`, method: 'GET', headers: access })
      if (res.status === 401 || (res.status >= 300 && res.status < 400) || /^\s*</.test(res.text)) throw new SessionGone(`${path} ${res.status}`)
      if (res.status >= 400) throw new UntisError('denied', `${path} ${res.status}`)
      return parse(res)
    }

    const app = await get('/api/rest/view/v1/app/data')
    const user = object(app.user)
    person = list<Json>(user.students)[0]?.id ?? object(user.person).id ?? person
    const year = object(app.currentSchoolYear)
    if (year.id) access['X-Webuntis-Api-School-Year-Id'] = String(year.id)
    const range = object(year.dateRange)
    const monday = weekOf(dayKey(now))[0]
    const until = (weeks: number) => addDays(monday, weeks * 7 - 1)

    const exams = await get('/api/exams', { startDate: compact(monday), endDate: compact(until(EXAM_WEEKS)), studentId: String(person), klasseId: '-1', withGrades: 'false' }).then(
      (body) => list<Json>(object(body.data).exams),
      (err: unknown) => {
        if ((err instanceof SessionGone && last) || (err instanceof UntisError && err.reason === 'denied')) return null
        throw err
      },
    )

    const start = [monday, dayOf(range.start) ?? monday].sort()[1]
    const end = [until(exams ? LESSON_WEEKS : EXAM_WEEKS), dayOf(range.end) ?? '9999'].sort()[0]
    const table = start > end ? { days: [] } : await get('/api/rest/view/v1/timetable/entries', { start, end, format: '4', resourceType: 'STUDENT', resources: String(person), periodTypes: '', timetableType: 'MY_TIMETABLE' })
    if (!Array.isArray(table.days)) throw new UntisError('broken', 'days')
    const days = list<Json>(table.days)
    if (days.length && days.every((d) => String(d.status).startsWith('NOT_ALLOWED'))) throw new UntisError('denied', String(days[0].status))

    const holidays = list<Json>(app.holidays).flatMap((h) => {
      const [from, to] = [dayOf(h.start), dayOf(h.end)]
      return from && to && to >= monday ? [{ name: line(h.name, PLACE), from, to }] : []
    })
    return { name: login.name, holidays, events: eventsOf(days, exams ?? [], until(LESSON_WEEKS)) }
  } finally {
    await send(rpc(`${base}/jsonrpc.do?${at}`, 'logout', {}, headers())).catch(() => undefined)
  }
}

function positions(entry: Entry, which: 'current' | 'removed'): Names[] {
  return Object.keys(entry).flatMap((key) => (/^position\d$/.test(key) ? list<Json>(entry[key]).flatMap((p) => (p[which] ? [p[which] as Names] : [])) : []))
}

const texts = (entry: Entry) => [entry.name, entry.substitutionText, entry.lessonInfo, entry.lessonText, entry.notesAll, ...list<{ text?: string }>(entry.texts).map((t) => t.text)].map((t) => line(t, NOTE)).filter(Boolean)

function stateOf(entry: Entry, moved: boolean): FeedEvent['state'] {
  if (entry.status === 'CANCELLED') return 'cancelled'
  if (entry.status === 'ADDITIONAL' || entry.type === 'ADDITIONAL_PERIOD') return 'extra'
  return entry.status === 'CHANGED' || moved ? 'changed' : 'normal'
}

function eventsOf(days: Json[], exams: Json[], lastLesson: string): FeedEvent[] {
  const events: FeedEvent[] = []
  const subjects = new Map<string, string>()
  const add = (event: Omit<FeedEvent, 'id'>, id: string) => {
    const twin = events.find((e) => e.kind === event.kind && e.day === event.day && e.from === event.from && e.to === event.to && e.title === event.title && e.state === event.state)
    if (!twin) events.push({ id: events.some((e) => e.id === id) ? `${id}-${events.length}` : id, ...event })
    else if (event.place && event.place !== twin.place) twin.place = line([twin.place, event.place].filter(Boolean).join(', '), PLACE)
  }
  const slots: { day: string; from: string; to: string; short: string; subject: string; words: string[] }[] = []

  for (const day of days) {
    const date = dayOf(day.date)
    if (!date) continue
    const rows = [...list<Entry>(day.gridEntries).map((entry) => ({ entry, whole: false })), ...list<Entry>(day.dayEntries).map((entry) => ({ entry, whole: true }))]
    for (const { entry, whole } of rows) {
      const now = positions(entry, 'current')
      const before = positions(entry, 'removed')
      const named = (type: string, from: Names[]) => from.filter((n) => n.type === type)
      const subject = named('SUBJECT', now)[0] ?? named('SUBJECT', before)[0]
      const words = texts(entry)
      const short = line(subject?.shortName, PLACE)
      const long = line(subject?.longName, TITLE) || short
      if (short) subjects.set(short, long)
      const title = long || line(words[0] ?? named('INFO', now)[0]?.longName ?? named('CLASS', now)[0]?.shortName ?? '–', TITLE)
      const place = line([...new Set(named('ROOM', now).map((r) => r.shortName).filter(Boolean))].join(', '), PLACE)
      const note = line([...new Set(words.filter((w) => w !== title))].join(' · '), NOTE)
      const state = stateOf(entry, before.length > 0)
      const from = whole ? '' : String(entry.duration?.start ?? '').slice(11, 16)
      const to = whole ? '' : String(entry.duration?.end ?? '').slice(11, 16)
      if (entry.type === 'EXAM' && state !== 'cancelled') slots.push({ day: date, from, to, short: short || title, subject: title, words })
      if (date > lastLesson) continue
      const kind = whole || entry.type === 'EVENT' ? 'event' : 'lesson'
      add({ day: date, from, to, title, ...(place ? { place } : {}), ...(note ? { note } : {}), state, kind }, `untis:${date}-${from || 'day'}-${short || title}`)
    }
  }

  for (const exam of exams) {
    const day = dayOf(exam.examDate)
    if (!day) continue
    const short = line(exam.subject, PLACE)
    const subject = subjects.get(short) ?? short
    const [type, name, text] = [exam.examType, exam.name, exam.text].map((t) => line(t, NOTE))
    const title = line([subject, type || name || 'Test'].filter(Boolean).join(' '), TITLE)
    const note = line([...new Set([name, text])].filter((t) => t && !title.includes(t)).join(' · '), NOTE)
    add({ day, from: clock(exam.startTime), to: clock(exam.endTime), title, ...(note ? { note } : {}), state: 'normal', kind: 'exam' }, `untis:exam-${exam.id ?? `${day}-${short}`}`)
  }
  for (const slot of slots) {
    const known = events.find((e) => e.kind === 'exam' && e.day === slot.day && sameSubject(e.title, slot.subject))
    if (known) {
      if (known.id === `untis:exam-${slot.day}-${slot.short}` && slot.to > known.to) known.to = slot.to
      continue
    }
    const label = slot.words.find((w) => w.length <= 40 && isTest(w, 'de')) ?? 'Test'
    add({ day: slot.day, from: slot.from, to: slot.to, title: line(label.includes(slot.subject) ? label : `${slot.subject} ${label}`, TITLE), state: 'normal', kind: 'exam' }, `untis:exam-${slot.day}-${slot.short}`)
  }
  return events.sort((a, b) => a.day.localeCompare(b.day) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}
