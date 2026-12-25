import { describe, expect, it } from 'vitest'
import { feed, lesson } from '../../core/plan/testkit'
import type { FeedProblem } from '../../core/types'
import { translate, type Key } from '../../i18n'
import { FeedError } from '../../core/school/problem'
import { accessOf, connectProblem, feedFacts, feedHint, formOf, needsYou, problemText, type SchoolForm } from './feeds'

const t = (key: Key, vars?: Record<string, string | number>) => translate('de', key, vars)
const now = new Date(2026, 11, 28, 16, 20).getTime()
const EVERY: FeedProblem[] = ['login', 'locked', 'school', 'many', 'denied', 'busy', 'offline', 'broken', 'link']

describe('what is wrong with a timetable', () => {
  it('has a sentence for every problem that says what to do', () => {
    for (const problem of EVERY) expect(problemText(problem, 'WebUntis', t)).toMatch(/\.$/)
    expect(new Set(EVERY.map((p) => problemText(p, 'WebUntis', t))).size).toBe(EVERY.length)
  })

  it('names the source and mentions the clock when a key was refused', () => {
    expect(problemText('offline', 'Familie', t)).toContain('Familie')
    expect(problemText('login', 'WebUntis', t, true)).toContain('Uhrzeit')
    expect(problemText('login', 'WebUntis', t)).not.toContain('Uhrzeit')
  })

  it('only bothers the person when waiting does not help', () => {
    expect(EVERY.filter(needsYou)).toEqual(['login', 'locked', 'school', 'denied', 'link'])
  })
})

describe('the row of a source', () => {
  it('invites to connect as long as there is nothing', () => {
    expect(feedHint('untis', undefined, undefined, now, t, 'de')).toBe(t('plan.untisHint'))
    expect(feedHint('calendar', feed([], { id: 'calendar', off: true }), undefined, now, t, 'de')).toBe(t('plan.calendarHint'))
  })

  it('says how fresh it is', () => {
    const own = feed([], { fetchedAt: new Date(2026, 11, 28, 15, 40).getTime() })
    expect(feedHint('untis', own, undefined, now, t, 'de')).toBe('Testschule, Stand heute 15:40')
    expect(feedHint('untis', own, 'loading', now, t, 'de')).toBe('Wird gerade geholt …')
  })

  it('tells the problem instead, also when it was never fetched', () => {
    expect(feedHint('untis', feed([]), 'login', now, t, 'de')).toBe(problemText('login', 'Testschule', t))
    expect(feedHint('untis', undefined, 'denied', now, t, 'de')).toBe(problemText('denied', 'WebUntis', t))
  })

  it('counts what arrived', () => {
    const events = [lesson('2026-12-28', '08:00', '08:50', 'Mathematik'), lesson('2026-12-28', '08:55', '09:45', 'Mathematik'), lesson('2027-01-08', '08:00', '09:45', 'Physik Test', { kind: 'exam' })]
    expect(feedFacts(feed(events), t)).toBe('2 Stunden, 1 Test')
    expect(feedFacts(feed(events.slice(0, 1)), t)).toBe('1 Stunde, keine Tests')
    expect(feedFacts(feed([lesson('2026-12-28', '17:00', '18:00', 'Chor', { kind: 'event' })], { id: 'calendar' }), t)).toBe('1 Termin')
  })
})

describe('the school form', () => {
  const school = { server: 'beispiel.webuntis.com', school: 'testschule', name: 'Testschule Wien', address: '' }
  const form = (over: Partial<SchoolForm>): SchoolForm => ({ way: 'password', school, user: ' alex ', password: 'geheim ', key: '', url: '', ...over })
  const code = 'untis://setschool?url=beispiel.webuntis.com&school=testschule&user=alex&key=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

  it('takes user name and password as they are', () => {
    expect(accessOf(form({}))).toEqual({ server: school.server, school: 'testschule', name: 'Testschule Wien', user: 'alex', password: 'geheim ' })
  })

  it('takes a key with or without gaps', () => {
    const wanted = { server: school.server, school: 'testschule', name: 'Testschule Wien', user: 'alex', key: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' }
    expect(accessOf(form({ way: 'key', key: 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq' }))).toEqual(wanted)
  })

  it('takes everything from the text of the code', () => {
    expect(accessOf(form({ way: 'key', user: '', key: code }))).toMatchObject({ user: 'alex', name: 'Testschule Wien', key: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' })
    expect(accessOf(form({ way: 'key', school: null, user: '', key: code }))).toMatchObject({ server: 'beispiel.webuntis.com', name: 'testschule' })
  })

  it('is not ready while something is missing', () => {
    expect(accessOf(form({ user: ' ' }))).toBeNull()
    expect(accessOf(form({ password: '' }))).toBeNull()
    expect(accessOf(form({ school: null }))).toBeNull()
    expect(accessOf(form({ way: 'key', key: 'nicht!gültig' }))).toBeNull()
    expect(accessOf(form({ way: 'link', url: '  ' }))).toBeNull()
  })

  it('starts with what is known when the access changes, but never with the secret', () => {
    const login = { server: school.server, school: 'testschule', name: 'Testschule Wien', user: 'alex' }
    expect(formOf({ ...login, password: 'geheim' }, 'password')).toEqual({ way: 'password', school, user: 'alex', password: '', key: '', url: '' })
    expect(formOf({ ...login, key: 'GEZDGNBVGY3TQOJQ' }, 'password')).toMatchObject({ way: 'key', school, user: 'alex', key: '' })
    expect(formOf({ url: 'https://kalender.example.test/a.ics' }, 'password')).toMatchObject({ way: 'link', school: null, url: 'https://kalender.example.test/a.ics' })
    expect(formOf(null, 'password')).toEqual({ way: 'password', school: null, user: '', password: '', key: '', url: '' })
  })

  it('needs no school for a calendar link', () => {
    expect(accessOf(form({ way: 'link', school: null, url: ' webcal://kalender.example.test/a.ics ' }))).toEqual({ url: 'webcal://kalender.example.test/a.ics' })
  })
})

describe('when connecting fails', () => {
  it('blames what really failed, the school or this computer', () => {
    expect(connectProblem(new FeedError('login'), 'Testschule', t)).toBe(problemText('login', 'Testschule', t))
    expect(connectProblem(new FeedError('login'), 'Testschule', t, true)).toBe(problemText('login', 'Testschule', t, true))
    const keyring = "Error invoking remote method 'secrets:set': Error: Error while encrypting the text provided to safeStorage.encryptString. Encryption is not available."
    expect(connectProblem(new Error(keyring), 'Testschule', t)).toBe(t('error.keyring'))
  })
})
