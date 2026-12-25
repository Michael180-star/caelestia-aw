import { describe, expect, it } from 'vitest'
import { askSchool, fromNative, loadCalendar, type Reply, type Transport } from './request'
import type { RawRequest } from './types'

const web = (pages: Record<string, Partial<Reply>>) => {
  const seen: Parameters<Transport>[0][] = []
  const send: Transport = async (req) => (seen.push(req), { status: 200, cookies: [], text: '', location: null, ...pages[req.url] })
  return { seen, send }
}
const get = (url: string): RawRequest => ({ url, method: 'GET', headers: {} })
const CAL = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR'

describe('asking the school', () => {
  it('reaches every WebUntis server and hands back cookies and text', async () => {
    const { send } = web({ 'https://beispiel.webuntis.com/WebUntis/': { status: 302, cookies: ['JSESSIONID=1; Path=/'], text: 'x', location: 'https://beispiel.webuntis.com/login' } })
    expect(await askSchool(send, get('https://beispiel.webuntis.com/WebUntis/'))).toEqual({ status: 302, cookies: ['JSESSIONID=1; Path=/'], text: 'x' })
  })

  it('reaches nothing else', async () => {
    const { send, seen } = web({})
    for (const url of ['http://beispiel.webuntis.com/', 'https://webuntis.com.example.test/', 'https://example.test/?webuntis.com', 'https://xwebuntis.com/', 'https://beispiel.webuntis.com:8443/', 'https://api.github.com/user'])
      await expect(askSchool(send, get(url)), url).rejects.toThrow()
    expect(seen).toEqual([])
  })
})

describe('loading a calendar', () => {
  it('follows a few redirects and returns the calendar', async () => {
    const { send, seen } = web({ 'https://example.test/a': { status: 302, location: '/b' }, 'https://example.test/b': { status: 301, location: 'https://andere.example.test/c.ics' }, 'https://andere.example.test/c.ics': { text: CAL } })
    expect(await loadCalendar(send, 'https://example.test/a')).toMatchObject({ status: 200, text: CAL })
    expect(seen.map((r) => r.url)).toEqual(['https://example.test/a', 'https://example.test/b', 'https://andere.example.test/c.ics'])
    expect(seen.every((r) => r.method === 'GET')).toBe(true)
  })

  it('never leaves https and never goes round in circles', async () => {
    const down = web({ 'https://example.test/a': { status: 302, location: 'http://example.test/a' } })
    await expect(loadCalendar(down.send, 'https://example.test/a')).rejects.toThrow()
    expect(down.seen).toHaveLength(1)
    const loop = web({ 'https://example.test/a': { status: 302, location: '/a' } })
    await expect(loadCalendar(loop.send, 'https://example.test/a')).rejects.toThrow()
    expect(loop.seen).toHaveLength(6)
    await expect(loadCalendar(loop.send, 'file:///etc/passwd')).rejects.toThrow()
  })

  it('hands over calendars only, so it cannot be used to read other pages', async () => {
    const { send } = web({ 'https://example.test/a': { text: '<html>Geheimes</html>' }, 'https://example.test/b': { text: `\ufeff\n${CAL}` }, 'https://example.test/c': { status: 503, text: 'Wartung' } })
    expect(await loadCalendar(send, 'https://example.test/a')).toMatchObject({ status: 200, text: '' })
    expect((await loadCalendar(send, 'https://example.test/b')).text).toContain('BEGIN:VCALENDAR')
    expect(await loadCalendar(send, 'https://example.test/c')).toMatchObject({ status: 503, text: '' })
  })
})

describe('replies of the phone', () => {
  it('takes joined cookies apart, dates with commas included', () => {
    const headers = { 'Set-Cookie': 'JSESSIONID=S1; Path=/WebUntis; HttpOnly, schoolname="_dGVzdA=="; Path=/, Tenant-Id="34"; Expires=Tue, 19 Oct 2027 08:00:00 GMT; Path=/' }
    expect(fromNative({ status: 200, headers, data: 'x' }).cookies).toEqual(['JSESSIONID=S1; Path=/WebUntis; HttpOnly', 'schoolname="_dGVzdA=="; Path=/', 'Tenant-Id="34"; Expires=Tue, 19 Oct 2027 08:00:00 GMT; Path=/'])
  })

  it('turns parsed JSON back into text and finds headers in any spelling', () => {
    expect(fromNative({ status: 200, headers: { 'content-type': 'application/json' }, data: { days: [] } })).toEqual({ status: 200, cookies: [], text: '{"days":[]}', location: null })
    expect(fromNative({ status: 302, headers: { location: '/WebUntis/', 'set-cookie': 'a=1' }, data: '' })).toEqual({ status: 302, cookies: ['a=1'], text: '', location: '/WebUntis/' })
    expect(fromNative({ status: 204, headers: {}, data: null }).text).toBe('')
  })
})
