import type { RawRequest, RawResponse } from './types'

export interface Reply extends RawResponse {
  location: string | null
}

export type Transport = (req: Omit<RawRequest, 'method'> & { method: string }) => Promise<Reply>

const SCHOOL = /^(?:[a-z0-9-]+\.)+webuntis\.com$/
const CALENDAR = /^\ufeff?\s*BEGIN:VCALENDAR/i
const HOPS = 5

const raw = ({ status, cookies, text }: Reply): RawResponse => ({ status, cookies, text })

export async function askSchool(send: Transport, req: RawRequest): Promise<RawResponse> {
  const url = new URL(req.url)
  if (url.protocol !== 'https:' || !SCHOOL.test(url.host)) throw new Error(`Host nicht erlaubt: ${url.host}`)
  return raw(await send(req))
}

export async function loadCalendar(send: Transport, address: string): Promise<RawResponse> {
  let url = new URL(address)
  for (let hop = 0; hop <= HOPS; hop++) {
    if (url.protocol !== 'https:') throw new Error(`Nur https: ${url.protocol}`)
    const reply = await send({ url: url.href, method: 'GET', headers: { Accept: 'text/calendar, */*;q=0.5' } })
    if (!reply.location) return raw({ ...reply, text: CALENDAR.test(reply.text) ? reply.text : '' })
    url = new URL(reply.location, url)
  }
  throw new Error('Zu viele Weiterleitungen')
}

export function fromNative(res: { status: number; headers: Record<string, string>; data: unknown }): Reply {
  const header = (name: string) => Object.entries(res.headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? ''
  return {
    status: res.status,
    cookies: header('set-cookie').split(/,\s*(?=[^;,=\s]+=)/).filter(Boolean),
    text: typeof res.data === 'string' ? res.data : res.data === null || res.data === undefined ? '' : JSON.stringify(res.data),
    location: header('location') || null,
  }
}
