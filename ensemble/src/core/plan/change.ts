import { dayKey } from '../time'
import type { DayPart, PlanItem, PlanKind, PlanSeries } from '../types'
import { isDay } from './days'
import { ended, moved, newItem, newSeries, patched, ticked, type PlanPatch } from './edit'
import { dateText, daysText, dayText, timeText, whenText } from './text'
import { findIn, type PlanState } from './view'

export interface PlanChange {
  items: PlanItem[]
  series: PlanSeries[]
  text: string
}

type Raw = Record<string, unknown>
type Values = Partial<Pick<PlanItem, 'title' | 'note' | 'day' | 'part' | 'time' | 'minutes' | 'kind' | 'fixed'>> & { repeat?: number[]; until?: string }

const MAX = 60
const EXAMPLE = '[{"do":"add","title":"Gym","day":"2026-12-29","part":"evening"}]'
const PARTS: DayPart[] = ['morning', 'afternoon', 'evening']
const KINDS: PlanKind[] = ['todo', 'test']
const NAMES: Record<string, string> = { title: 'Titel', note: 'Notiz', minutes: 'Dauer', kind: 'Art', fixed: 'fest', until: 'Ende' }

class Refused extends Error {}

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '')

function timeOf(v: unknown): string | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clean(v))
  return m && `${m[1].padStart(2, '0')}:${m[2]}`
}

function weekdaysOf(v: unknown): number[] | null {
  const days = (Array.isArray(v) ? v : String(v).split(',')).map((d) => (String(d).trim() === '' ? NaN : Number(d) % 7))
  return days.length && days.every((d) => Number.isInteger(d) && d >= 0) ? [...new Set(days)].sort() : null
}

function valuesOf(c: Raw, today: string): Values {
  const out: Values = {}
  const none = (v: unknown) => v === null || v === ''
  if (c.title !== undefined) {
    if (!clean(c.title)) throw new Refused('title darf nicht leer sein')
    out.title = clean(c.title)
  }
  if (c.note !== undefined) out.note = typeof c.note === 'string' ? c.note.trim() : ''
  if (c.day !== undefined) {
    if (!none(c.day) && !isDay(clean(c.day))) throw new Refused('day muss ein Datum wie 2026-12-29 oder null sein')
    out.day = none(c.day) ? null : clean(c.day)
    if (out.day && out.day < today) throw new Refused(`${out.day} ist schon vorbei`)
  }
  if (c.time !== undefined) {
    out.time = none(c.time) ? null : timeOf(c.time)
    if (!none(c.time) && !out.time) throw new Refused('time muss eine Uhrzeit wie 15:00 oder null sein')
    if (out.time) out.part = null
  }
  if (c.part !== undefined && !(out.time && none(c.part))) {
    if (!none(c.part) && !PARTS.includes(c.part as DayPart)) throw new Refused('part muss morning, afternoon, evening oder null sein')
    if (!out.time) out.part = none(c.part) ? null : (c.part as DayPart)
    if (out.part && c.time === undefined) out.time = null
  }
  if (c.minutes !== undefined) {
    const minutes = Math.round(Number(c.minutes))
    if (c.minutes !== null && !(minutes >= 1 && minutes <= 1440)) throw new Refused('minutes muss zwischen 1 und 1440 liegen')
    out.minutes = c.minutes === null ? null : minutes
  }
  if (c.kind !== undefined) {
    if (!KINDS.includes(c.kind as PlanKind)) throw new Refused('kind muss todo oder test sein')
    out.kind = c.kind as PlanKind
  }
  if (typeof c.fixed === 'boolean') out.fixed = c.fixed
  if (c.repeat !== undefined && !none(c.repeat)) {
    const days = weekdaysOf(c.repeat)
    if (!days) throw new Refused('repeat muss Wochentage wie "1,3" enthalten (0 = Sonntag)')
    out.repeat = days
  }
  if (c.until !== undefined && !none(c.until)) {
    if (!isDay(clean(c.until)) || clean(c.until) < today) throw new Refused('until muss ein kommendes Datum wie 2027-06-30 sein')
    out.until = clean(c.until)
  }
  return out
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const differing = <T extends object>(entry: T, values: Partial<T>) => Object.fromEntries(Object.entries(values).filter(([k, v]) => !same(entry[k as keyof T], v))) as Partial<T>
const PLACE = ['day', 'time', 'part', 'days']
const FIXED = 'ist fest. Nur mit "force": true, und nur, wenn der Mensch genau das will.'

export function changePlan(s: PlanState, raw: string, now: number): PlanChange {
  const none = (text: string): PlanChange => ({ items: [], series: [], text })
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return none(`Fehler: changes muss eine JSON-Liste sein, zum Beispiel ${EXAMPLE}.`)
  }
  const changes = (Array.isArray(parsed) ? parsed : [parsed]) as unknown[]
  if (!changes.length) return none('Fehler: changes ist leer.')
  if (changes.length > MAX) return none(`Fehler: höchstens ${MAX} Änderungen auf einmal.`)

  const today = dayKey(now)
  const items = new Map<string, PlanItem>()
  const series = new Map<string, PlanSeries>()
  let state = s
  const putItem = (item: PlanItem) => {
    items.set(item.id, item)
    state = { ...state, plan: { ...state.plan, [item.id]: item } }
  }
  const putSeries = (x: PlanSeries) => {
    series.set(x.id, x)
    state = { ...state, series: { ...state.series, [x.id]: x } }
  }
  const place = (i: PlanItem) => whenText(i, today)
  const weekly = (x: PlanSeries) => [daysText(x.days), timeText(x)].filter(Boolean).join(' ')
  const others = (patch: object) => Object.keys(patch).filter((k) => !PLACE.includes(k)).map((k) => NAMES[k]).filter(Boolean)

  function add(c: Raw): string {
    const { repeat, until, day = null, title, ...rest } = valuesOf(c, today)
    if (!title) throw new Refused('title fehlt')
    if (repeat) {
      const x = newSeries({ ...rest, title, days: repeat, by: 'claude', ...(day ? { from: day } : {}), ...(until ? { until } : {}) }, now)
      putSeries(x)
      return `neu [${x.id}]: ${title}, ${x.days.length === 7 ? '' : 'jeden '}${weekly(x)}${until ? `, bis ${dateText(until, today)}` : ''}`
    }
    const twin = Object.values(state.plan).find((i) => !i.deletedAt && i.day === day && i.title.toLowerCase() === title.toLowerCase())
    if (twin) throw new Refused(`steht ${day ? `am ${dayText(day, today)}` : 'ohne Tag'} schon im Plan [${twin.id}]`)
    const item = newItem({ ...rest, title, day, by: 'claude' }, now)
    putItem(item)
    return `neu [${item.id}]: ${title}, ${place(item)}${item.kind === 'test' ? ' (Test)' : ''}`
  }

  function setSeries(x: PlanSeries, c: Raw): string {
    const { repeat, day, ...rest } = valuesOf(c, today)
    if (day !== undefined) throw new Refused(`gilt jede Woche. Nimm repeat, oder für einen einzelnen Tag die Kennung ${x.id}@JJJJ-MM-TT`)
    const patch = differing(x, { ...rest, ...(repeat ? { days: repeat } : {}) } as Partial<PlanSeries>)
    if (!Object.keys(patch).length) throw new Refused('keine neuen Werte')
    const next = { ...x, ...patch, updatedAt: now }
    putSeries(next)
    const news = [weekly(next) !== weekly(x) && `jetzt ${weekly(next)} (vorher ${weekly(x)})`, others(patch).length && `${others(patch).join(', ')} geändert`]
    return `[${x.id}] ${next.title}: ${news.filter(Boolean).join(', ')}`
  }

  function set(i: PlanItem, c: Raw): string {
    const { repeat, until, day, ...rest } = valuesOf(c, today)
    if (repeat || until) throw new Refused('repeat geht nur bei add und bei Einträgen, die jede Woche gelten')
    const patch = differing(i, { ...rest, ...(day === undefined ? {} : { day }) } as Partial<PlanItem>) as PlanPatch
    if (!Object.keys(patch).length) throw new Refused('keine neuen Werte')
    if (i.fixed && c.force !== true && PLACE.some((k) => k in patch)) throw new Refused(FIXED)
    const by = i.by === 'auto' ? { by: 'claude' as const } : {}
    const next = moved(i, day === undefined ? i.day : day, { ...patch, ...by }, now)
    putItem(next)
    const news = [place(next) !== place(i) && `jetzt ${place(next)} (vorher ${place(i)})`, others(patch).length && `${others(patch).join(', ')} geändert`]
    return `[${i.id}] ${next.title}: ${news.filter(Boolean).join(', ')}`
  }

  function apply(c: Raw, id: string, item: PlanItem | null, x: PlanSeries | null): string {
    if (c.do === 'add') return add(c)
    if (!['set', 'done', 'open', 'remove'].includes(String(c.do))) throw new Refused('do muss add, set, done, open oder remove sein')
    if (x) {
      if (c.do === 'set') return setSeries(x, c)
      if (c.do !== 'remove') throw new Refused(`gilt jede Woche. Nimm die Kennung ${x.id}@JJJJ-MM-TT`)
      if (x.fixed && c.force !== true) throw new Refused(FIXED)
      const end = ended(state, x, now)
      putSeries(end.series)
      end.items.forEach(putItem)
      return `[${x.id}] ${x.title}: beendet`
    }
    if (!item) {
      const foreign = Object.values(s.feeds).some((f) => f.events.some((e) => e.id === id))
      throw new Refused(foreign ? 'kommt aus dem Stundenplan oder Kalender und lässt sich hier nicht ändern' : 'gibt es nicht (mehr)')
    }
    if (c.do === 'set') return set(item, c)
    if (c.do === 'remove') {
      if (item.fixed && c.force !== true) throw new Refused(FIXED)
      putItem(patched(item, { deletedAt: now }, now))
      return `[${id}] ${item.title}: gelöscht`
    }
    const done = c.do === 'done'
    if (item.kind === 'test') throw new Refused('ist ein Test und hat kein Kästchen')
    if ((item.doneAt !== null) === done) throw new Refused(done ? 'ist schon erledigt' : 'ist schon offen')
    putItem(ticked(item, done, now))
    return `[${id}] ${item.title}: ${done ? 'erledigt' : 'wieder offen'}`
  }

  const did: string[] = []
  const refused: string[] = []
  for (const change of changes) {
    if (!change || typeof change !== 'object' || Array.isArray(change)) {
      refused.push(`${JSON.stringify(change)}: keine Änderung, erwartet wird ein Objekt mit "do"`)
      continue
    }
    const c = change as Raw
    const id = clean(c.id)
    const known = state.series[id]
    const x = known && !known.deletedAt && (!known.until || known.until >= today) ? known : null
    const item = x ? null : findIn(state, id)
    const name = x?.title ?? item?.title ?? (clean(c.title) || null)
    try {
      did.push(apply(c, id, item, x))
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      const reason = e.message
      refused.push(name ? `„${name}“${/^(ist|gilt|steht|kommt) /.test(reason) ? ' ' : ': '}${reason}` : `${id ? `[${id}] ` : ''}${reason}`)
    }
  }
  const block = (title: string, lines: string[]) => (lines.length ? [`${title}:`, ...lines.map((line) => `- ${line}`)] : [])
  return { items: [...items.values()], series: [...series.values()], text: [...block('Geändert', did), ...block('Nicht geändert', refused)].join('\n') }
}
