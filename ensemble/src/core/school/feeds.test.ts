import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RawResponse } from '../../platform/types'
import { initialState, store } from '../store'
import { entry, FakeUntis } from './fake'
import { EVERY_MS, Feeds, FRESH_MS } from './feeds'
import type { SchoolLogin } from './untis'

const start = new Date('2026-10-19T10:00').getTime()
const MIN = 60_000
let untis: FakeUntis
let secrets: Record<string, string>
let claims: string[]
let mine: boolean
let calendar: Partial<RawResponse> | 'offline'
let asked: string[]

const ics = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e, n) => ['BEGIN:VEVENT', `UID:${n}`, ...e.split('|'), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')

const device = () =>
  new Feeds({
    platform: {
      untis: (req) => ((untis.now = Date.now()), untis.send(req)),
      calendar: async (url) => {
        asked.push(url)
        if (calendar === 'offline') throw new Error('net::ERR_INTERNET_DISCONNECTED')
        return { status: 200, cookies: [], text: '', ...calendar }
      },
      secrets: { get: async (k) => secrets[k] ?? null, set: async (k, v) => void (secrets[k] = v), remove: async (k) => void delete secrets[k] },
    },
    claim: async (key) => (claims.push(key), mine),
    sleep: async () => undefined,
  })
const login = (over: Partial<SchoolLogin> = {}): SchoolLogin => ({ server: untis.server, school: untis.school, name: 'Testschule', user: untis.user, password: untis.password, ...over })
const visits = () => untis.paths().filter((p) => p.endsWith('/entries')).length
const logins = () => untis.requests.filter((r) => r.body?.includes('"authenticate"')).length
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
const why = (run: Promise<unknown>) => run.then(() => 'ok', (err: { reason?: string }) => err.reason)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(start)
  store.set(initialState(), true)
  untis = new FakeUntis()
  untis.days = { '2026-10-20': [entry('2026-10-20', '08:00', '08:50', ['M', 'Mathematik'])] }
  secrets = {}
  claims = []
  asked = []
  mine = true
  calendar = { text: ics('SUMMARY:Zahnarzt|DTSTART:20261020T150000') }
})

afterEach(() => void vi.useRealTimers())

describe('connecting the timetable', () => {
  it('shows it at once and keeps the access on this device', async () => {
    const feed = await device().connect('untis', login())
    expect(feed).toMatchObject({ id: 'untis', name: 'Testschule', fetchedAt: start, events: [{ title: 'Mathematik' }] })
    expect(store.get().feeds.untis).toEqual(feed)
    expect(store.get().dirty).toEqual(['/feeds/untis.json'])
    expect(store.get().secrets.untis).toBe(true)
    expect(JSON.parse(secrets.untis)).toEqual(login())
  })

  it('keeps nothing when the sign-in is refused', async () => {
    expect(await why(device().connect('untis', login({ password: 'falsch' })))).toBe('login')
    expect(secrets).toEqual({})
    expect(store.get().feeds).toEqual({})
    expect(store.get().feedStatus).toEqual({})
  })

  it('takes a calendar link as well, and knows a timetable by its address', async () => {
    const feeds = device()
    expect(await feeds.connect('calendar', { url: 'webcal://kalender.example.test/privat.ics' })).toMatchObject({ id: 'calendar', name: 'kalender.example.test', events: [{ title: 'Zahnarzt', kind: 'event' }] })
    expect(asked).toEqual(['https://kalender.example.test/privat.ics'])
    expect(await feeds.connect('calendar', { url: 'https://beispiel.webuntis.com/WebUntis/Ical.do?school=x' })).toMatchObject({ id: 'untis', name: 'WebUntis', events: [{ title: 'Zahnarzt', kind: 'lesson' }] })
    expect(Object.keys(secrets).sort()).toEqual(['calendar', 'untis'])
  })

  it('says what is wrong with a link', async () => {
    const attempt = (reply: typeof calendar, url = 'https://example.test/a.ics') => ((calendar = reply), why(device().connect('calendar', { url })))
    expect(await attempt({ status: 404 })).toBe('link')
    expect(await attempt({ text: '<html>Anmelden</html>' })).toBe('link')
    expect(await attempt({ text: 'BEGIN:VCALENDAR' })).toBe('link')
    expect(await attempt({}, 'kein link')).toBe('link')
    expect(await attempt({ status: 503 })).toBe('busy')
    expect(await attempt('offline')).toBe('offline')
    expect(secrets).toEqual({})
  })
})

describe('keeping it fresh', () => {
  it('fetches again only when the data is old enough', async () => {
    const feeds = device()
    await feeds.connect('untis', login())
    later(FRESH_MS - 1)
    await feeds.refresh(FRESH_MS)
    expect(visits()).toBe(1)
    later(1)
    await feeds.refresh(EVERY_MS)
    expect(visits()).toBe(1)
    await feeds.refresh(FRESH_MS)
    expect(visits()).toBe(2)
    expect(store.get().feeds.untis.fetchedAt).toBe(Date.now())
    await feeds.refresh(0)
    expect(visits()).toBe(3)
    expect(claims).toHaveLength(1)
  })

  it('does nothing on a device without access', async () => {
    await device().refresh(0)
    expect(untis.requests).toEqual([])
  })

  it('leaves the visit to the device that was first', async () => {
    secrets.untis = JSON.stringify(login())
    mine = false
    const feeds = device()
    await feeds.refresh(EVERY_MS)
    await feeds.refresh(EVERY_MS)
    expect(untis.requests).toEqual([])
    expect(claims).toHaveLength(1)
    mine = true
    later(6 * MIN)
    await feeds.refresh(EVERY_MS)
    expect(visits()).toBe(1)
  })

  it('never tries a refused sign-in again by itself, not even after a restart', async () => {
    const feeds = device()
    await feeds.connect('untis', login())
    const old = store.get().feeds.untis
    untis.loginError = -8504
    later(EVERY_MS)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({ untis: 'login' })
    expect(store.get().feeds.untis).toEqual(old)
    store.set({ feedStatus: {} })
    later(EVERY_MS)
    const restarted = device()
    await restarted.refresh(EVERY_MS)
    expect(logins()).toBe(2)
    expect(store.get().feedStatus).toEqual({ untis: 'login' })
    untis.loginError = null
    await restarted.refresh(0)
    expect(store.get().feedStatus).toEqual({})
    later(EVERY_MS)
    await restarted.refresh(EVERY_MS)
    expect(visits()).toBe(3)
  })

  it('tries again soon after a network problem and later after a broken answer', async () => {
    const feeds = device()
    await feeds.connect('untis', login())
    untis.answer = () => 'offline'
    later(EVERY_MS)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({ untis: 'offline' })
    untis.answer = (path) => (path.endsWith('/entries') ? { json: {} } : undefined)
    later(4 * MIN)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({ untis: 'offline' })
    later(MIN)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({ untis: 'broken' })
    untis.answer = null
    later(10 * MIN)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({ untis: 'broken' })
    later(50 * MIN)
    await feeds.refresh(EVERY_MS)
    expect(store.get().feedStatus).toEqual({})
  })

  it('says that it is fetching, and keeps “busy” for a server that is', async () => {
    const feeds = device()
    await feeds.connect('calendar', { url: 'https://example.test/a.ics' })
    const seen: unknown[] = []
    const off = store.subscribe((s) => seen.push(s.feedStatus.calendar))
    later(FRESH_MS)
    await feeds.refresh(FRESH_MS)
    off()
    expect([...new Set(seen)]).toEqual(['loading', undefined])
    calendar = { status: 503 }
    later(FRESH_MS)
    await feeds.refresh(FRESH_MS)
    expect(store.get().feedStatus).toEqual({ calendar: 'busy' })
  })

  it('answers several calls at once with one visit', async () => {
    secrets.untis = JSON.stringify(login())
    const feeds = device()
    await Promise.all([feeds.refresh(EVERY_MS), feeds.refresh(EVERY_MS), feeds.refresh(FRESH_MS)])
    expect(visits()).toBe(1)
  })
})

describe('asking for it by hand', () => {
  it('counts even while the regular visit is still deciding', async () => {
    secrets.untis = JSON.stringify(login())
    mine = false
    const feeds = device()
    await Promise.all([feeds.refresh(EVERY_MS), feeds.refresh(0)])
    expect(visits()).toBe(1)
  })
})

describe('disconnecting', () => {
  it('clears the timetable everywhere and drops the access on every device', async () => {
    const feeds = device()
    await feeds.connect('untis', login())
    const phone = secrets
    secrets = { ...phone }
    await feeds.disconnect('untis')
    expect(secrets).toEqual({})
    expect(store.get().secrets.untis).toBe(false)
    expect(store.get().feeds.untis).toMatchObject({ off: true, events: [], holidays: [] })
    secrets = phone
    const before = untis.requests.length
    later(EVERY_MS)
    await device().refresh(EVERY_MS)
    expect(untis.requests).toHaveLength(before)
    expect(secrets).toEqual({})
  })

  it('a new connection afterwards counts again', async () => {
    const feeds = device()
    await feeds.connect('untis', login())
    await feeds.disconnect('untis')
    later(MIN)
    await feeds.connect('untis', login())
    expect(store.get().feeds.untis.off).toBeUndefined()
    expect(store.get().feeds.untis.events).toHaveLength(1)
  })
})
