import { beforeEach, describe, expect, it } from 'vitest'
import { entry, FakeUntis } from './fake'
import { FeedError } from './problem'
import { fetchSchool, findSchools, readSchoolCode, type SchoolLogin } from './untis'

const now = new Date('2026-10-19T10:00').getTime()
const MATHS: [string, string] = ['M', 'Mathematik']
const GERMAN: [string, string] = ['D', 'Deutsch']
let untis: FakeUntis
let pauses: number[]

beforeEach(() => {
  untis = new FakeUntis()
  untis.now = now
  pauses = []
})

const login = (over: Partial<SchoolLogin> = {}): SchoolLogin => ({ server: untis.server, school: untis.school, name: 'Testschule Beispielstadt', user: untis.user, password: untis.password, ...over })
const fetchIt = (over: Partial<SchoolLogin> = {}) => fetchSchool(untis.send, login(over), now, async (ms) => void pauses.push(ms))
const reason = async (over: Partial<SchoolLogin> = {}) => fetchIt(over).then(() => 'ok', (err: unknown) => (err instanceof FeedError ? err.reason : String(err)))
const count = (path: string) => untis.paths().filter((p) => p.endsWith(path)).length

describe('finding a school', () => {
  it('searches by name', async () => {
    expect(await findSchools(untis.send, ' Beispielstadt ')).toEqual([{ server: untis.server, school: untis.school, name: 'Testschule Beispielstadt', address: '1010 Beispielstadt, Schulgasse 1' }])
    expect(await findSchools(untis.send, 'gibt es nicht')).toEqual([])
  })

  it('says when the name fits too many schools and when there is no network', async () => {
    await expect(findSchools(untis.send, 'schule')).rejects.toMatchObject({ reason: 'many' })
    untis.answer = () => 'offline'
    await expect(findSchools(untis.send, 'Beispielstadt')).rejects.toMatchObject({ reason: 'offline' })
  })

  it('takes the school from a WebUntis link without asking anyone', async () => {
    expect(await findSchools(untis.send, 'https://beispiel.webuntis.com/WebUntis/?school=test+schule#/basic/login')).toEqual([{ server: 'beispiel.webuntis.com', school: 'test schule', name: 'test schule', address: 'beispiel.webuntis.com' }])
    expect(untis.requests).toEqual([])
  })
})

describe('the code from the WebUntis profile', () => {
  it('holds everything needed to sign in', () => {
    const code = `untis://setschool?url=beispiel.webuntis.com&school=testschule&user=alex&key=${untis.key}&schoolNumber=3456700`
    expect(readSchoolCode(code)).toEqual({ server: 'beispiel.webuntis.com', school: 'testschule', name: 'testschule', user: 'alex', key: untis.key })
    expect(readSchoolCode(` ${code.replace('url=', 'url=https%3A%2F%2F')}\n`)).toMatchObject({ server: 'beispiel.webuntis.com' })
  })

  it('is refused when something is missing or leads elsewhere', () => {
    for (const code of ['', 'https://example.test', 'untis://setschool?url=beispiel.webuntis.com&school=a&user=b', `untis://setschool?url=example.test&school=a&user=b&key=${untis.key}`, 'untis://setschool?url=beispiel.webuntis.com&school=a&user=b&key=0189', `untis://setschool?url=webuntis.com.example.test&school=a&user=b&key=${untis.key}`]) expect(readSchoolCode(code)).toBeNull()
  })
})

describe('fetching the timetable', () => {
  it('reads lessons, changes, events, tests and holidays', async () => {
    untis.days = {
      '2026-10-19': [
        entry('2026-10-19', '08:55', '09:45', GERMAN, { status: 'CANCELLED' }),
        entry('2026-10-19', '08:00', '08:50', MATHS),
        entry('2026-10-19', '10:00', '10:50', ['E', 'Englisch'], { room: ['R14', 'Raum 14'], oldRoom: ['R12', 'Raum 12'], substitutionText: 'Raum\n14' }),
        entry('2026-10-19', '11:00', '11:50', ['PH', 'Physik'], { type: 'ADDITIONAL_PERIOD' }),
      ],
      '2026-10-21': [entry('2026-10-21', '08:00', '13:00', null, { type: 'EVENT', lessonText: 'Wandertag', room: ['', ''] })],
      '2026-10-23': [entry('2026-10-23', '08:00', '08:50', MATHS, { type: 'EXAM' }), entry('2026-10-23', '08:55', '09:45', MATHS, { type: 'EXAM' })],
    }
    untis.allDay = { '2026-10-22': [entry('2026-10-22', '00:00', '23:59', null, { type: 'EVENT', name: 'Tag der offenen Tür' })] }
    untis.exams = [{ id: 4711, examType: 'Schularbeit', name: '1. Schularbeit', examDate: 20261023, startTime: 800, endTime: 945, subject: 'M', teachers: ['HUB'], rooms: ['R204'], text: 'Funktionen, Seite 12' }]
    untis.holidays = [{ id: 1, name: 'Herbstferien', start: '2026-10-26T00:00:00', end: '2026-10-31T00:00:00', bookable: false }, { id: 2, name: 'Sommer', start: '2026-07-04', end: '2026-09-06' }]

    const data = await fetchIt()
    expect(data.name).toBe('Testschule Beispielstadt')
    expect(data.holidays).toEqual([{ name: 'Herbstferien', from: '2026-10-26', to: '2026-10-31' }])
    expect(data.events.map(({ id: _id, ...e }) => e)).toEqual([
      { day: '2026-10-19', from: '08:00', to: '08:50', title: 'Mathematik', place: 'R204', state: 'normal', kind: 'lesson' },
      { day: '2026-10-19', from: '08:55', to: '09:45', title: 'Deutsch', place: 'R204', state: 'cancelled', kind: 'lesson' },
      { day: '2026-10-19', from: '10:00', to: '10:50', title: 'Englisch', place: 'R14', note: 'Raum 14', state: 'changed', kind: 'lesson' },
      { day: '2026-10-19', from: '11:00', to: '11:50', title: 'Physik', place: 'R204', state: 'extra', kind: 'lesson' },
      { day: '2026-10-21', from: '08:00', to: '13:00', title: 'Wandertag', state: 'normal', kind: 'event' },
      { day: '2026-10-22', from: '', to: '', title: 'Tag der offenen Tür', place: 'R204', state: 'normal', kind: 'event' },
      { day: '2026-10-23', from: '08:00', to: '08:50', title: 'Mathematik', place: 'R204', state: 'normal', kind: 'lesson' },
      { day: '2026-10-23', from: '08:00', to: '09:45', title: 'Mathematik Schularbeit', note: '1. Schularbeit · Funktionen, Seite 12', state: 'normal', kind: 'exam' },
      { day: '2026-10-23', from: '08:55', to: '09:45', title: 'Mathematik', place: 'R204', state: 'normal', kind: 'lesson' },
    ])
    expect(data.events.find((e) => e.kind === 'exam')!.id).toBe('untis:exam-4711')
    expect(new Set(data.events.map((e) => e.id)).size).toBe(data.events.length)
  })

  it('signs in and out once per visit and asks for five weeks of lessons and ten of tests', async () => {
    await fetchIt()
    expect(untis.paths()).toEqual(['POST /jsonrpc.do', 'GET /api/token/new', 'GET /api/rest/view/v1/app/data', 'GET /api/exams', 'GET /api/rest/view/v1/timetable/entries', 'POST /jsonrpc.do'])
    expect(JSON.parse(untis.requests.at(-1)!.body!)).toMatchObject({ method: 'logout' })
    const table = new URL(untis.requests[4].url).searchParams
    expect([table.get('start'), table.get('end'), table.get('resourceType'), table.get('resources')]).toEqual(['2026-10-19', '2026-11-22', 'STUDENT', '512'])
    const exams = new URL(untis.requests[3].url).searchParams
    expect([exams.get('startDate'), exams.get('endDate'), exams.get('studentId')]).toEqual(['20261019', '20261227', '512'])
    expect(untis.requests[4].headers).toMatchObject({ 'Tenant-Id': '3456700', 'X-Webuntis-Api-School-Year-Id': '28' })
  })

  it('signs in with the key from the profile instead of a password', async () => {
    untis.days = { '2026-10-20': [entry('2026-10-20', '08:00', '08:50', MATHS)] }
    expect((await fetchIt({ password: undefined, key: untis.key })).events).toHaveLength(1)
    expect(untis.paths()[0]).toBe('POST /jsonrpc_intern.do')
  })

  it('takes the first child of a parent account and otherwise the person from the sign-in', async () => {
    untis.account = { id: 1, students: [{ id: 88, displayName: 'Mia' }, { id: 89, displayName: 'Alex' }], person: { id: 5 } }
    await fetchIt()
    untis.account = { id: 1, students: [], person: null }
    await fetchIt()
    expect(untis.requests.filter((r) => r.url.includes('timetable/entries')).map((r) => new URL(r.url).searchParams.get('resources'))).toEqual(['88', '777'])
  })

  it('never repeats a refused sign-in', async () => {
    expect(await reason({ password: 'falsch' })).toBe('login')
    expect(untis.requests).toHaveLength(1)
    for (const [code, why] of [[-8509, 'locked'], [-8998, 'locked'], [-8522, 'locked'], [-8500, 'school'], [-8999, 'denied']] as const) {
      untis.loginError = code
      expect(await reason()).toBe(why)
    }
    expect(untis.requests).toHaveLength(6)
    expect(pauses).toEqual([])
  })

  it('refuses servers that are not WebUntis without asking them', async () => {
    expect(await reason({ server: 'webuntis.com.example.test' })).toBe('school')
    expect(untis.requests).toEqual([])
  })

  it('starts over once when the session is gone, and gives up the second time', async () => {
    untis.answer = (path, n) => (path.endsWith('/entries') && n === 1 ? { text: '<html>Login</html>' } : undefined)
    expect(await reason()).toBe('ok')
    expect(count('/token/new')).toBe(2)
    untis.answer = (path) => (path.endsWith('/entries') ? { status: 302 } : undefined)
    expect(await reason()).toBe('broken')
    expect(count('/token/new')).toBe(4)
  })

  it('waits a little when the server is busy or away, but not forever', async () => {
    untis.answer = (path, n) => (path.endsWith('/data') && n < 3 ? (n === 1 ? { status: 429 } : 'offline') : undefined)
    expect(await reason()).toBe('ok')
    expect(pauses).toEqual([2000, 8000])
    untis.answer = () => ({ status: 503 })
    expect(await reason()).toBe('busy')
    untis.answer = () => 'offline'
    expect(await reason()).toBe('offline')
    expect(untis.requests).toHaveLength(8 + 3 + 3)
  })

  it('finds tests in the timetable when the school keeps the list to itself', async () => {
    untis.exams = null
    untis.days = {
      '2026-10-23': [entry('2026-10-23', '08:00', '08:50', GERMAN, { type: 'EXAM', lessonInfo: 'Schularbeit' }), entry('2026-10-23', '08:55', '09:45', GERMAN, { type: 'EXAM' })],
      '2026-12-10': [entry('2026-12-10', '08:00', '08:50', MATHS, { type: 'EXAM' }), entry('2026-12-10', '09:00', '09:50', GERMAN)],
    }
    const { events } = await fetchIt()
    expect(events.filter((e) => e.kind === 'exam')).toEqual([
      { id: 'untis:exam-2026-10-23-D', day: '2026-10-23', from: '08:00', to: '09:45', title: 'Deutsch Schularbeit', state: 'normal', kind: 'exam' },
      { id: 'untis:exam-2026-12-10-M', day: '2026-12-10', from: '08:00', to: '08:50', title: 'Mathematik Test', state: 'normal', kind: 'exam' },
    ])
    expect(events.filter((e) => e.day === '2026-12-10' && e.kind === 'lesson')).toEqual([])
  })

  it('keeps the old data when the list of tests fails only for now', async () => {
    untis.answer = (path) => (path === '/api/exams' ? { status: 500 } : undefined)
    expect(await reason()).toBe('busy')
  })

  it('gets by without the list when it only ever answers with the login page', async () => {
    untis.answer = (path) => (path === '/api/exams' ? { text: '<html></html>' } : undefined)
    expect(await reason()).toBe('ok')
  })

  it('never takes a broken answer for a free week', async () => {
    untis.answer = (path) => (path.endsWith('/entries') ? { json: { format: 4, errors: [{ code: 1 }] } } : undefined)
    expect(await reason()).toBe('broken')
    untis.answer = (path) => (path.endsWith('/entries') ? { text: 'Service läuft gleich' } : undefined)
    expect(await reason()).toBe('broken')
    untis.answer = null
    untis.dayStatus = 'NOT_ALLOWED'
    expect(await reason()).toBe('denied')
    untis.answer = (path) => (path.endsWith('/entries') ? { status: 403, json: {} } : undefined)
    expect(await reason()).toBe('denied')
  })

  it('asks only within the school year', async () => {
    untis.year = { id: 28, dateRange: { start: '2026-09-07', end: '2026-10-30' } }
    await fetchIt()
    expect(new URL(untis.requests.find((r) => r.url.includes('/entries'))!.url).searchParams.get('end')).toBe('2026-10-30')
    untis.year = { id: 27, dateRange: { start: '2025-09-01', end: '2026-07-03' } }
    expect((await fetchIt()).events).toEqual([])
    expect(count('/entries')).toBe(1)
    untis.year = null
    expect(await reason()).toBe('ok')
    expect(count('/entries')).toBe(2)
  })

  it('shortens and flattens texts, because they reach Claude', async () => {
    untis.days = { '2026-10-19': [entry('2026-10-19', '08:00', '08:50', ['X', `Projekt\n\n${'sehr '.repeat(60)}`], { lessonInfo: `<b>Bitte</b>\u202e ${'mitbringen '.repeat(60)}` })] }
    const [event] = (await fetchIt()).events
    expect(event.title.length).toBeLessThanOrEqual(120)
    expect(event.title).toMatch(/^Projekt sehr .*…$/)
    expect(event.note!.length).toBeLessThanOrEqual(300)
    expect(event.note).toMatch(/^Bitte mitbringen/)
  })

  it('shows parallel groups of one lesson once', async () => {
    untis.days = { '2026-10-19': [entry('2026-10-19', '08:00', '08:50', MATHS), entry('2026-10-19', '08:00', '08:50', MATHS, { room: ['R7', 'Raum 7'] })] }
    expect((await fetchIt()).events).toMatchObject([{ title: 'Mathematik', place: 'R204, R7' }])
  })
})
