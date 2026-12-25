import { runInNewContext } from 'node:vm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bundleRunner } from './bundle'
import { handOver } from './shelf'
import { createGitHub } from '../core/github/api'
import { FakeGitHub } from '../core/github/fake'
import { RepoSync } from '../core/github/sync'
import type { SyncHost } from '../core/sync/host'
import { notificationId } from '../core/ids'
import { QUIET } from '../core/prompts'
import { item, series } from '../core/plan/testkit'
import { account } from '../core/testkit'
import { utcDay } from '../core/time'
import type { Account, AccountUsage, Device, PlanItem, Routine } from '../core/types'
import type { BackgroundConfig } from '../platform/types'

type Listener = (resolve: (value?: unknown) => void, reject: (e: unknown) => void, details?: unknown) => void
type Shown = { id: number; title: string; body: string; autoCancel?: boolean; actionTypeId?: string }
type Init = { method: string; headers: Record<string, string>; body?: string }

const MIN = 60_000
const HOUR = 60 * MIN
const now = new Date('2026-12-21T07:05:00').getTime()
const due = new Date('2026-12-21T07:00:00').getTime()
const DEVICE = 'dev_phone'
const SETTINGS = { onboarded: true, pauseAll: false, quietFrom: '22:00', quietTo: '06:30', workWhere: 'auto', distribution: 'subscriptions-first', cloudKeepAliveMin: 10, notify: { 'needs-you': true, plan: true, done: true, brief: true, checkin: false, limit: true } }
const noHost: SyncHost = { synced: () => ({}), dirty: () => [], build: () => null, apply: () => undefined, removed: () => undefined, markSynced: () => undefined }

let source = ''

beforeAll(async () => {
  source = await bundleRunner()
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
})

afterEach(() => vi.useRealTimers())

function routine(over: Partial<Routine> = {}): Routine {
  return { id: 'brief', title: 'Morgen-Brief', prompt: '', schedule: { type: 'daily', time: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }, runOn: 'auto', enabled: true, builtin: 'brief', threadId: 'main', lastRunAt: null, createdAt: now - 48 * HOUR, updatedAt: now - 48 * HOUR, ...over }
}

const pro = (over: Partial<Account> = {}) => account({ id: 'pro', cloud: { routineId: 'trig_pro', startsPerDay: 5 }, ...over })
const pc = (seenAt: number): Device => ({ id: 'dev_pc', name: 'PC', kind: 'desktop', seenAt, freeSubscription: true })

function repo(over: { routines?: Routine[]; accounts?: Account[]; usage?: Record<string, AccountUsage>; settings?: object; pcSeen?: number } = {}): FakeGitHub {
  return new FakeGitHub({
    'state/routines.json': JSON.stringify(over.routines ?? [routine()]),
    'state/accounts.json': JSON.stringify({ accounts: over.accounts ?? [pro()], usage: over.usage ?? {} }),
    'state/settings.json': JSON.stringify({ ...SETTINGS, ...over.settings }),
    'state/devices/dev_pc.json': JSON.stringify(pc(over.pcSeen ?? now - 2 * HOUR)),
  })
}

function config(gh: FakeGitHub, over: Partial<BackgroundConfig> = {}): BackgroundConfig {
  return {
    repo: gh.repo,
    branch: 'main',
    github: gh.token,
    device: DEVICE,
    routines: { pro: 'tok-pro', max: 'tok-max' },
    system: 'SYSTEM',
    prompts: { brief: 'BRIEF', checkin: 'CHECKIN', week: 'WEEK' },
    texts: { taskDone: 'Fertig: {title}', needsYou: 'Braucht dich', reply: 'Claude hat geantwortet', plan: { open: 'Noch {left}, dann {n} Tage', start: 'Noch {left}, dann geht es los' } },
    seen: [],
    ...over,
  }
}

function phone(gh: FakeGitHub, fireStatus: (routineId: string) => number = () => 200) {
  const kv = new Map<string, string>()
  const shown: Shown[] = []
  const fired: { routine: string; auth: string; text: string }[] = []
  const listeners = new Map<string, Listener>()
  const net = { offline: false, requests: 0 }
  const fetch = async (url: string, init: Init) => {
    net.requests++
    if (net.offline) throw new Error(url)
    const m = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/([^/]+)\/fire$/.exec(url)
    let res: Response
    if (m) {
      fired.push({ routine: m[1], auth: init.headers.authorization, text: (JSON.parse(init.body!) as { text: string }).text })
      res = new Response(JSON.stringify({ claude_code_session_id: 'sess_1', claude_code_session_url: 'https://claude.ai/code/sess_1' }), { status: fireStatus(m[1]) })
    } else res = await gh.fetch(url, init)
    const ok = res.status >= 200 && res.status < 300
    const data = ok ? await res.text() : ''
    return { ok, status: ok ? res.status : -1, url, error: ok ? null : url, json: async () => JSON.parse(data), text: async () => data }
  }
  // Die Maschine im Hintergrund kennt kein Intl.
  runInNewContext(`delete globalThis.Intl;${source}`, {
    Date,
    TextEncoder,
    TextDecoder,
    console,
    setTimeout,
    crypto: { getRandomValues: (a: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(a), randomUUID: () => crypto.randomUUID() },
    addEventListener: (name: string, fn: Listener) => listeners.set(name, fn),
    fetch,
    CapacitorKV: { get: (k: string) => ({ value: kv.get(k) ?? null }), set: (k: string, v: string) => void kv.set(k, v), remove: (k: string) => void kv.delete(k) },
    CapacitorNotifications: { schedule: (list: Shown[]) => void shown.push(...list) },
  })
  const check = () => new Promise<void>((resolve, reject) => listeners.get('check')!(() => resolve(), reject))
  const configure = (config: BackgroundConfig | null) =>
    handOver(async (change = {}) => {
      for (const [k, v] of Object.entries(change)) v === null ? kv.delete(k) : kv.set(k, v)
      return Object.fromEntries(kv)
    }, config)
  return { configure, check, kv, shown, fired, net }
}

const runOf = (text: string) => /lauf=([\w-]+) zweig=main/.exec(text)![1]
const jobId = (r: string, at: number) => `job-${r}-${at.toString(36)}`

function inbox(gh: FakeGitHub, run: string, id: string, over: object = {}) {
  const job = { id, run, kind: 'routine', title: 'Morgen-Brief', prompt: 'BRIEF', system: 'SYSTEM', threadId: 'main', routineId: 'brief', origin: DEVICE, createdAt: now - 10 * MIN, ...over }
  gh.write({ [`cloud/inbox/${run}/${id}.json`]: JSON.stringify(job) })
}

function finish(gh: FakeGitHub, run: string, id: string, result: object) {
  gh.write({ [`out/${id}/result.json`]: JSON.stringify({ status: 'done', text: '', at: now - MIN, ...result }) }, `claude/ensemble-${run}`)
}

describe('background runner', () => {
  it('fires a due routine once while the PC is away and the app on the phone then stays out', async () => {
    const gh = repo()
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    expect(p.fired).toEqual([{ routine: 'trig_pro', auth: 'Bearer tok-pro', text: expect.stringMatching(/^lauf=r[\w]+ zweig=main$/) }])
    const run = runOf(p.fired[0].text)
    const files = gh.files()
    expect(JSON.parse(files[`claims/${utcDay(due)}/routine-brief-${due}.json`])).toMatchObject({ device: `${DEVICE}:bg` })
    expect(JSON.parse(files[`cloud/runs/${run}.json`])).toEqual({ run, account: 'pro', device: DEVICE, firedAt: now, keepAliveMin: 10, sessionId: 'sess_1', sessionUrl: 'https://claude.ai/code/sess_1' })
    expect(JSON.parse(files[`cloud/inbox/${run}/${jobId('brief', due)}.json`])).toEqual({
      id: jobId('brief', due),
      run,
      kind: 'routine',
      title: 'Morgen-Brief',
      prompt: 'BRIEF',
      system: 'SYSTEM',
      threadId: 'main',
      routineId: 'brief',
      origin: DEVICE,
      createdAt: now,
    })

    vi.setSystemTime(now + 15 * MIN)
    await p.check()
    expect(p.fired).toHaveLength(1)
    const app = new RepoSync(createGitHub({ repo: gh.repo, token: gh.token, fetch: gh.fetch }), noHost, 'main')
    expect(await app.claim(`routine-brief-${due}`, due, DEVICE)).toBe(false)
  })

  it('leaves routines to an online PC, to pause and to routines bound to the PC', async () => {
    for (const gh of [repo({ pcSeen: now - MIN }), repo({ settings: { pauseAll: true } }), repo({ routines: [routine({ runOn: 'pc' })] }), repo({ settings: { workWhere: 'pc' } })]) {
      const p = phone(gh)
      await p.configure(config(gh))
      await p.check()
      expect(p.fired).toEqual([])
      expect(Object.keys(gh.files()).filter((f) => f.startsWith('claims/'))).toEqual([])
    }
  })

  it('starts one cloud session for routines due together and counts its own starts against the day', async () => {
    const checkin = routine({ id: 'check', title: 'Check-in', builtin: 'checkin', schedule: { type: 'daily', time: '07:02', days: [0, 1, 2, 3, 4, 5, 6] } })
    const later = routine({ id: 'later', title: 'Später', builtin: undefined, prompt: 'Schau nach', schedule: { type: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }, createdAt: now - HOUR, updatedAt: now - HOUR })
    const gh = repo({ routines: [routine(), checkin, later], accounts: [pro({ cloud: { routineId: 'trig_pro', startsPerDay: 1 } })] })
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    expect(p.fired).toHaveLength(1)
    const run = runOf(p.fired[0].text)
    const jobs = Object.keys(gh.files()).filter((f) => f.startsWith(`cloud/inbox/${run}/`))
    expect(jobs.sort()).toEqual([`cloud/inbox/${run}/${jobId('brief', due)}.json`, `cloud/inbox/${run}/${jobId('check', due + 2 * MIN)}.json`])
    expect(JSON.parse(gh.files()[`cloud/inbox/${run}/${jobId('check', due + 2 * MIN)}.json`])).toMatchObject({ prompt: 'CHECKIN', title: 'Check-in' })

    vi.setSystemTime(now + HOUR)
    await p.check()
    expect(p.fired).toHaveLength(1)
    expect(await p.configure(config(gh))).toEqual({ starts: [{ account: 'pro', at: now }] })
    expect(await p.configure(config(gh))).toEqual({ starts: [] })
  })

  it('lets a claim held by another device win and never fires for it', async () => {
    const gh = repo()
    gh.write({ [`claims/${utcDay(due)}/routine-brief-${due}.json`]: JSON.stringify({ device: 'dev_pc', at: due }) })
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    vi.setSystemTime(now + 15 * MIN)
    await p.check()
    expect(p.fired).toEqual([])
    expect(gh.calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
  })

  it('moves to the next subscription when a start fails and waits when none is left', async () => {
    const gh = repo({ accounts: [pro(), account({ id: 'max', order: 1, cloud: { routineId: 'trig_max', startsPerDay: 5 } })] })
    const p = phone(gh, (id) => (id === 'trig_pro' ? 429 : 200))
    await p.configure(config(gh))
    await p.check()
    expect(p.fired.map((f) => f.routine)).toEqual(['trig_pro', 'trig_max'])
    expect(JSON.parse(gh.files()[`cloud/runs/${runOf(p.fired[1].text)}.json`])).toMatchObject({ account: 'max' })
    expect(await p.configure(config(gh))).toEqual({ starts: [{ account: 'max', at: now }] })

    const lone = repo()
    const q = phone(lone, () => 500)
    await q.configure(config(lone))
    await q.check()
    vi.setSystemTime(now + 15 * MIN)
    await q.check()
    expect(q.fired).toHaveLength(1)
    expect(Object.keys(lone.files()).some((f) => f.startsWith('cloud/'))).toBe(false)
  })

  it('retries after a dead network without losing the slot', async () => {
    const gh = repo()
    const p = phone(gh)
    await p.configure(config(gh))
    p.net.offline = true
    await p.check()
    p.net.offline = false
    vi.setSystemTime(now + 15 * MIN)
    await p.check()
    expect(p.fired).toHaveLength(1)
    expect(Object.keys(gh.files()).filter((f) => f.startsWith('cloud/inbox/'))).toHaveLength(1)
  })

  it('tells about a finished cloud reply once', async () => {
    const gh = repo({ pcSeen: now - MIN })
    inbox(gh, 'r1', 'job-a')
    finish(gh, 'r1', 'job-a', { text: '## Guten Morgen\n\nHeute drei Dinge.' })
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    await p.check()
    finish(gh, 'r1', 'job-b', { text: 'egal' })
    await p.check()
    expect(p.shown).toEqual([{ id: notificationId('cloud-job-a'), title: 'Morgen-Brief', body: 'Guten Morgen', autoCancel: true }])
  })

  it('tells about tasks and chat replies from this phone only and keeps quiet otherwise', async () => {
    const gh = repo({ pcSeen: now - MIN })
    inbox(gh, 'r1', 'job-task', { kind: 'task', title: 'Steuer', routineId: undefined, taskId: 't1' })
    inbox(gh, 'r1', 'job-ask', { kind: 'task', title: 'Reise', routineId: undefined, taskId: 't2' })
    inbox(gh, 'r1', 'job-chat', { kind: 'chat', title: 'Chat', routineId: undefined })
    inbox(gh, 'r1', 'job-pc', { kind: 'chat', title: 'Chat', routineId: undefined, origin: 'dev_pc' })
    inbox(gh, 'r1', 'job-quiet', { title: 'Check-in' })
    inbox(gh, 'r1', 'job-seen', { kind: 'chat', routineId: undefined })
    inbox(gh, 'r1', 'job-cancel', { kind: 'task', routineId: undefined, taskId: 't3' })
    inbox(gh, 'r1', 'job-failed', { kind: 'task', routineId: undefined, taskId: 't4' })
    gh.write({ 'cloud/inbox/r1/job-cancel.cancel': '' })
    finish(gh, 'r1', 'job-task', { text: 'Erledigt.\n\nDetails folgen.' })
    finish(gh, 'r1', 'job-ask', { status: 'ask', text: 'Welches Datum?' })
    finish(gh, 'r1', 'job-chat', { text: 'Hier ist die Antwort.' })
    finish(gh, 'r1', 'job-pc', { text: 'Für den PC' })
    finish(gh, 'r1', 'job-quiet', { text: QUIET })
    finish(gh, 'r1', 'job-seen', { text: 'Schon gesehen' })
    finish(gh, 'r1', 'job-cancel', { text: 'Abgebrochen' })
    finish(gh, 'r1', 'job-failed', { status: 'failed', text: 'Fehler' })
    const p = phone(gh)
    await p.configure(config(gh, { seen: ['job-seen'] }))
    await p.check()
    expect(p.shown.map((n) => [n.id, n.title, n.body])).toEqual([
      [notificationId('cloud-job-ask'), 'Braucht dich', 'Welches Datum?'],
      [notificationId('cloud-job-chat'), 'Claude hat geantwortet', 'Hier ist die Antwort.'],
      [notificationId('cloud-job-task'), 'Fertig: Steuer', 'Erledigt.'],
    ])
  })

  it('the weekly planning runs here too and reports as part of the plan', async () => {
    const week = routine({ id: 'week', title: 'Wochenplanung', builtin: 'week', prompt: 'alt' })
    const gh = repo({ routines: [week] })
    inbox(gh, 'r1', 'job-w', { title: 'Wochenplanung', routineId: 'week' })
    finish(gh, 'r1', 'job-w', { text: 'Deine Woche steht.' })
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    expect(JSON.parse(gh.files()[`cloud/inbox/${runOf(p.fired[0].text)}/${jobId('week', due)}.json`])).toMatchObject({ prompt: 'WEEK' })
    expect(p.shown).toMatchObject([{ title: 'Wochenplanung', body: 'Deine Woche steht.' }])
  })

  it('plans the week with the text of the routine as long as the app was only updated and not opened', async () => {
    const gh = repo({ routines: [routine({ id: 'week', title: 'Wochenplanung', builtin: 'week', prompt: 'PLANE' })] })
    const p = phone(gh)
    const { week, ...older } = config(gh).prompts
    await p.configure(config(gh, { prompts: older as BackgroundConfig['prompts'] }))
    await p.check()
    expect(week).toBe('WEEK')
    expect(JSON.parse(gh.files()[`cloud/inbox/${runOf(p.fired[0].text)}/${jobId('week', due)}.json`])).toMatchObject({ prompt: 'PLANE' })
  })

  it('stays silent in quiet hours and for kinds switched off', async () => {
    const night = new Date('2026-12-21T23:00:00').getTime()
    vi.setSystemTime(night)
    const gh = repo({ pcSeen: night - MIN, routines: [routine({ createdAt: night, updatedAt: night })] })
    inbox(gh, 'r1', 'job-a')
    finish(gh, 'r1', 'job-a', { text: 'Gute Nacht', at: night - MIN })
    const p = phone(gh)
    await p.configure(config(gh))
    await p.check()
    expect(p.shown).toEqual([])

    vi.setSystemTime(now)
    const off = repo({ pcSeen: now - MIN, settings: { notify: { ...SETTINGS.notify, brief: false } } })
    inbox(off, 'r2', 'job-b')
    finish(off, 'r2', 'job-b', { text: 'Guten Morgen' })
    const q = phone(off)
    await q.configure(config(off))
    await q.check()
    expect(q.shown).toEqual([])
  })

  describe('the evening reminder', () => {
    const today = '2026-12-21'
    const evening = new Date(`${today}T19:05:00`).getTime()
    const planned = (items: PlanItem[], settings: object = {}) => {
      const gh = repo({ routines: [], settings: { planRemindAt: '19:00', ...settings } })
      const [old, recent] = [items.slice(0, 1), items.slice(1)]
      gh.write({
        'state/plan/2026-11.json': JSON.stringify(old),
        'state/plan/2026-12.json': JSON.stringify(recent),
        'state/series.json': JSON.stringify([series({ title: 'Müll', days: [1], part: 'evening' })]),
        'state/streak.json': JSON.stringify({ '2026-12-19': 'kept', '2026-12-20': 'kept' }),
      })
      return gh
    }
    const items = () => [item({ title: 'Oma anrufen', day: today }), item({ title: 'Mathe HÜ', day: today, doneAt: now }), item({ title: 'Morgen', day: '2026-12-22' })]

    it('comes once a day after the chosen time with what is open in the repo', async () => {
      const gh = planned(items())
      const p = phone(gh)
      await p.configure(config(gh))
      await p.check()
      expect(p.shown).toEqual([])
      vi.setSystemTime(evening)
      await p.check()
      vi.setSystemTime(evening + 15 * MIN)
      await p.check()
      expect(p.shown).toEqual([{ id: notificationId(`plan-${today}`), title: 'Noch 2, dann 3 Tage', body: 'Müll, Oma anrufen', autoCancel: true, actionTypeId: 'plan' }])
      vi.setSystemTime(evening + 7 * 24 * HOUR)
      await p.check()
      expect(p.shown.slice(1)).toEqual([expect.objectContaining({ title: 'Noch 1, dann 3 Tage', body: 'Müll' })])
    })

    it('waits for the network and reads only once', async () => {
      const gh = planned(items())
      const p = phone(gh)
      await p.configure(config(gh))
      vi.setSystemTime(evening)
      p.net.offline = true
      await p.check()
      expect(p.shown).toEqual([])
      p.net.offline = false
      await p.check()
      expect(p.shown).toHaveLength(1)
      const { requests } = p.net
      await p.check()
      expect(p.net.requests - requests).toBeLessThanOrEqual(2)
    })

    it('respects the switch and the quiet hours, and settings from an older app', async () => {
      const shown = async (settings: object, at = evening) => {
        vi.setSystemTime(now)
        const gh = planned(items(), settings)
        const p = phone(gh)
        await p.configure(config(gh))
        vi.setSystemTime(at)
        await p.check()
        return p.shown.length
      }
      expect(await shown({ notify: { ...SETTINGS.notify, plan: false } })).toBe(0)
      expect(await shown({}, new Date(`${today}T22:30:00`).getTime())).toBe(0)
      expect(await shown({ onboarded: false })).toBe(0)
      expect(await shown({ planRemindAt: undefined, notify: { 'needs-you': true, done: true, brief: true, checkin: false, limit: true } })).toBe(1)
    })
  })

  it('forgets everything when the app disconnects', async () => {
    const gh = repo()
    const p = phone(gh)
    await p.configure(config(gh))
    expect(await p.configure(null)).toEqual({ starts: [] })
    await p.check()
    expect(p.net.requests).toBe(0)
    expect([...p.kv.keys()]).toEqual([])
  })
})
