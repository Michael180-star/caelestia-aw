import type { RawRequest, RawResponse } from '../../platform/types'
import { daysBetween, daysFrom } from '../plan/days'
import { totp } from './totp'

type Names = [short: string, long: string]
type Reply = Partial<RawResponse> & { json?: unknown }

const resource = (type: string, [shortName, longName]: Names) => ({ type, status: 'REGULAR', shortName, longName, displayName: longName, displayNameLabel: null })
const position = (type: string, current: Names | null, removed: Names | null = null) => [{ current: current && resource(type, current), removed: removed && resource(type, removed) }]

let ids = 7000

export function entry(day: string, from: string, to: string, subject: Names | null, over: { room?: Names; oldRoom?: Names } & Record<string, unknown> = {}) {
  const { room = ['R204', 'Raum 204'], oldRoom, ...rest } = over
  return {
    ids: [++ids],
    duration: { start: `${day}T${from}`, end: `${day}T${to}` },
    type: 'NORMAL_TEACHING_PERIOD',
    status: 'REGULAR',
    statusDetail: null,
    name: null,
    layoutStartPosition: 0,
    layoutWidth: 1000,
    layoutGroup: 0,
    color: '#f0f0f0',
    notesAll: '',
    icons: [],
    position1: position('TEACHER', ['HUB', 'Huber']),
    position2: subject && position('SUBJECT', subject),
    position3: position('ROOM', room, oldRoom),
    position4: null,
    texts: [],
    lessonText: '',
    lessonInfo: null,
    substitutionText: '',
    userName: null,
    ...rest,
  }
}

export class FakeUntis {
  readonly server = 'beispiel.webuntis.com'
  readonly school = 'testschule'
  readonly user = 'alex'
  readonly password = 'geheim'
  readonly key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  readonly requests: RawRequest[] = []
  now = 0
  days: Record<string, object[]> = {}
  allDay: Record<string, object[]> = {}
  exams: object[] | null = []
  holidays: object[] = []
  year: object | null = { id: 28, name: '2026/2027', dateRange: { start: '2026-09-07', end: '2027-07-02' }, timeGrid: { units: [] } }
  account: object = { id: 41, name: 'alex', person: { id: 512, displayName: 'Alex' }, students: [] }
  loginError: number | null = null
  dayStatus = 'REGULAR'
  answer: ((path: string, count: number) => Reply | 'offline' | undefined) | null = null
  private session = ''
  private counts: Record<string, number> = {}

  readonly paths = () => this.requests.map((r) => `${r.method} ${new URL(r.url).pathname.replace('/WebUntis', '')}`)

  readonly send = async (req: RawRequest): Promise<RawResponse> => {
    this.requests.push(req)
    const url = new URL(req.url)
    const path = url.pathname.replace('/WebUntis', '')
    this.counts[path] = (this.counts[path] ?? 0) + 1
    const reply = this.answer?.(path, this.counts[path]) ?? (await this.reply(req, url, path))
    if (reply === 'offline') throw new Error('net::ERR_INTERNET_DISCONNECTED')
    return { status: 200, cookies: [], text: 'json' in reply ? JSON.stringify(reply.json) : '', ...reply }
  }

  private async reply(req: RawRequest, url: URL, path: string): Promise<Reply> {
    const body = req.body ? (JSON.parse(req.body) as { method: string; params: never }) : null
    if (body?.method === 'searchSchool') return this.search((body.params as { search: string }[])[0].search)
    if (body?.method === 'authenticate') {
      const { user, password } = body.params as { user: string; password: string }
      return this.enter(user === this.user && password === this.password && url.searchParams.get('school') === this.school)
    }
    if (body?.method === 'getUserData2017') {
      const { auth } = (body.params as { auth: { user: string; otp: string; clientTime: number } }[])[0]
      return this.enter(auth.user === this.user && auth.otp === (await totp(this.key, this.now)) && auth.clientTime === this.now, true)
    }
    const cookies = Object.fromEntries((req.headers.Cookie ?? '').split('; ').map((c) => c.split('=')))
    if (body?.method === 'logout') return this.leave()
    if (!this.session || cookies.JSESSIONID !== this.session) return this.loginPage()
    if (path === '/api/token/new') return req.headers.Accept ? { status: 406 } : { text: `eyJ0eXAi.${this.session}.sig` }
    if (req.headers.Authorization !== `Bearer eyJ0eXAi.${this.session}.sig` || req.headers['Tenant-Id'] !== '3456700') return this.loginPage()
    const at = (name: string) => url.searchParams.get(name) ?? ''
    if (path === '/api/rest/view/v1/app/data') return { json: { currentSchoolYear: this.year, holidays: this.holidays, user: this.account, permissions: [] } }
    if (path === '/api/rest/view/v1/timetable/entries') {
      const range = daysFrom(at('start'), daysBetween(at('start'), at('end')) + 1)
      const resourceOf = { id: Number(at('resources')), shortName: 'Alex', longName: 'Alex', displayName: 'Alex' }
      return { json: { format: 4, days: range.map((date) => ({ date, resourceType: at('resourceType'), resource: resourceOf, status: this.dayStatus, dayEntries: this.allDay[date] ?? [], gridEntries: this.days[date] ?? [], backEntries: [] })), errors: [] } }
    }
    if (path === '/api/exams') return this.exams ? { json: { data: { exams: this.exams } } } : { status: 403, json: { errorMessage: 'no right for getExams' } }
    return { status: 404 }
  }

  private search(text: string): Reply {
    if (text === 'schule') return { json: { id: '1', error: { code: -6003, message: 'too many results' }, jsonrpc: '2.0' } }
    const schools = [{ server: this.server, loginName: this.school, displayName: 'Testschule Beispielstadt', address: '1010 Beispielstadt, Schulgasse 1', schoolId: 1 }]
    return { json: { id: '1', result: { size: schools.length, schools: schools.filter((s) => s.displayName.toLowerCase().includes(text.toLowerCase())) }, jsonrpc: '2.0' } }
  }

  private enter(ok: boolean, app = false): Reply {
    const error = this.loginError ?? (ok ? null : -8504)
    if (error) return { json: { jsonrpc: '2.0', id: '1', error: { code: error, message: 'bad credentials' } } }
    this.session = `S${this.requests.length}`
    const result = app ? { userData: { elemType: 'STUDENT', elemId: 777 } } : { sessionId: this.session, personType: 5, personId: 777, klasseId: 9 }
    return { json: { jsonrpc: '2.0', id: '1', result }, cookies: [`JSESSIONID=${this.session}; Path=/WebUntis; Secure; HttpOnly`, 'schoolname="_dGVzdHNjaHVsZQ=="; Path=/; Secure', 'Tenant-Id="3456700"; Expires=Tue, 19 Oct 2027 08:00:00 GMT; Path=/; Secure'] }
  }

  private leave(): Reply {
    this.session = ''
    return { json: { jsonrpc: '2.0', id: '1', result: null } }
  }

  private loginPage(): Reply {
    return { text: '\n<!DOCTYPE html><html><body>Login</body></html>' }
  }
}
