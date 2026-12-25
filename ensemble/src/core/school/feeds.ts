import type { Platform, RawResponse } from '../../platform/types'
import { addDays, weekOf } from '../plan/days'
import { setFeed } from '../plan/actions'
import { store } from '../store'
import { dayKey } from '../time'
import type { Feed, FeedId, FeedProblem } from '../types'
import { calendarUrl, parseCalendar } from './calendar'
import { FeedError } from './problem'
import { fetchSchool, findSchools, type School, type SchoolData, type SchoolLogin } from './untis'

export type Access = SchoolLogin | { url: string }

export const FEED_IDS: FeedId[] = ['untis', 'calendar']
export const FRESH_MS = 30 * 60_000
export const EVERY_MS = 2 * 60 * 60_000
const AGAIN_MS: Partial<Record<FeedProblem, number>> = { offline: 5 * 60_000, busy: 60 * 60_000, broken: 60 * 60_000, link: 60 * 60_000 }
const LOST_MS = 5 * 60_000
const WEEKS = 10
const SCHOOL_HOST = /(?:^|\.)webuntis\.com$/

interface Deps {
  platform: Pick<Platform, 'untis' | 'calendar' | 'secrets'>
  claim(key: string, at: number): Promise<boolean>
  sleep?: (ms: number) => Promise<void>
}

type Stored = Access & { refused?: FeedProblem }

const problemOf = (err: unknown): FeedProblem => (err instanceof FeedError ? err.reason : 'offline')

export class Feeds {
  private nextAt: Partial<Record<FeedId, number>> = {}
  private running: Promise<void> | null = null

  constructor(private deps: Deps) {}

  search(text: string): Promise<School[]> {
    return findSchools(this.send, text)
  }

  async connect(id: FeedId, access: Access): Promise<Feed> {
    const url = 'url' in access ? calendarUrl(access.url) : null
    if ('url' in access && !url) throw new FeedError('link')
    const target = url && SCHOOL_HOST.test(new URL(url).hostname) ? 'untis' : id
    const own = url ? { url } : access
    const feed = await this.fetch(target, own)
    await this.deps.platform.secrets.set(target, JSON.stringify(own))
    this.know(target, true)
    this.settle(target, null)
    setFeed(feed)
    return feed
  }

  async disconnect(id: FeedId): Promise<void> {
    await this.forget(id)
    const feed = store.get().feeds[id]
    if (feed) setFeed({ ...feed, events: [], holidays: [], fetchedAt: Date.now(), off: true })
  }

  async access(id: FeedId): Promise<Access | null> {
    const stored = await this.stored(id)
    if (!stored) return null
    const { refused: _refused, ...access } = stored
    return access as Access
  }

  async adopt(id: FeedId, access: Access): Promise<void> {
    await this.deps.platform.secrets.set(id, JSON.stringify(access))
    this.know(id, true)
    this.settle(id, null)
  }

  refresh(maxAge: number): Promise<void> {
    const run = maxAge && this.running ? this.running : (this.running ?? Promise.resolve()).then(() => this.refreshAll(maxAge))
    this.running = run
    return run.finally(() => {
      if (this.running === run) this.running = null
    })
  }

  private async refreshAll(maxAge: number) {
    for (const id of FEED_IDS) await this.refreshOne(id, maxAge)
  }

  private async refreshOne(id: FeedId, maxAge: number) {
    const now = Date.now()
    const feed = store.get().feeds[id]
    if (maxAge && (now < (this.nextAt[id] ?? 0) || (feed && !feed.off && now - feed.fetchedAt < maxAge))) return
    const stored = await this.stored(id)
    if (!stored) return
    if (feed?.off) return this.forget(id)
    if (maxAge && stored.refused) return this.settle(id, stored.refused)
    if (maxAge && !(await this.deps.claim(`feed-${id}-${Math.floor(now / FRESH_MS)}`, now).catch(() => false))) {
      this.nextAt[id] = now + LOST_MS
      return
    }
    const { refused, ...access } = stored
    this.settle(id, 'loading')
    try {
      const fresh = await this.fetch(id, access as Access)
      if (refused) await this.deps.platform.secrets.set(id, JSON.stringify(access))
      this.settle(id, null)
      setFeed(fresh)
    } catch (err) {
      const problem = problemOf(err)
      const again = AGAIN_MS[problem]
      if (again) this.nextAt[id] = now + again
      else await this.deps.platform.secrets.set(id, JSON.stringify({ ...access, refused: problem }))
      this.settle(id, problem)
    }
  }

  private async fetch(id: FeedId, access: Access): Promise<Feed> {
    const now = Date.now()
    const data = 'url' in access ? await this.fetchCalendar(access.url, id === 'untis', now) : await fetchSchool(this.send, access, now, this.deps.sleep)
    return { id, ...data, fetchedAt: now }
  }

  private async fetchCalendar(url: string, lessons: boolean, now: number): Promise<SchoolData> {
    const monday = weekOf(dayKey(now))[0]
    const res = await this.load(url)
    if (res.status === 429 || res.status >= 500) throw new FeedError('busy', `HTTP ${res.status}`)
    if (res.status !== 200 || !/^\ufeff?\s*BEGIN:VCALENDAR/i.test(res.text)) throw new FeedError('link', `HTTP ${res.status}`)
    try {
      const { name, events } = parseCalendar(res.text, monday, addDays(monday, WEEKS * 7 - 1), lessons)
      return { name: name || (lessons ? 'WebUntis' : new URL(url).hostname), events, holidays: [] }
    } catch (err) {
      throw new FeedError('link', err instanceof Error ? err.message : '')
    }
  }

  private load = async (url: string): Promise<RawResponse> => {
    if (!this.deps.platform.calendar) throw new FeedError('offline')
    return this.deps.platform.calendar(url).catch((err: unknown) => {
      throw new FeedError('offline', err instanceof Error ? err.message : String(err))
    })
  }

  private send = (req: Parameters<NonNullable<Platform['untis']>>[0]): Promise<RawResponse> => {
    if (!this.deps.platform.untis) return Promise.reject(new Error('untis'))
    return this.deps.platform.untis(req)
  }

  private async stored(id: FeedId): Promise<Stored | null> {
    const text = await this.deps.platform.secrets.get(id).catch(() => null)
    try {
      return text ? (JSON.parse(text) as Stored) : null
    } catch {
      return null
    }
  }

  private async forget(id: FeedId) {
    await this.deps.platform.secrets.remove(id)
    this.know(id, false)
    this.settle(id, null)
  }

  private know(id: FeedId, known: boolean) {
    store.set((s) => ({ secrets: { ...s.secrets, [id]: known } }))
  }

  private settle(id: FeedId, status: FeedProblem | 'loading' | null) {
    const { [id]: old, ...rest } = store.get().feedStatus
    if (old === (status ?? undefined)) return
    store.set({ feedStatus: status ? { ...rest, [id]: status } : rest })
  }
}
