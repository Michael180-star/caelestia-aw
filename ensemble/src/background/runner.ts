import { pcOnline, pickAccount } from '../core/accounts'
import { toBase64, utf8 } from '../core/base64'
import { firstParagraph, parseReply } from '../core/brief'
import { fireUrl } from '../core/cloud/fire'
import { NOTIFY, REMIND_AT } from '../core/defaults'
import { reminder, reminderDue } from '../core/plan/remind'
import type { PlanState } from '../core/plan/view'
import { firePayload, jobPath, parseRunTree, RUN_PREFIX, runInfoPath, runOf, type CloudJob, type RunInfo, type RunResult } from '../core/cloud/protocol'
import type { TreeEntry } from '../core/github/api'
import { notificationId, uid } from '../core/ids'
import { emptyUsage } from '../core/limits'
import { previousRun } from '../core/schedule'
import { dayKey, inQuietHours, utcDay } from '../core/time'
import type { Account, AccountUsage, DayResult, Device, NotifyKind, PlanItem, PlanSeries, Routine, Settings } from '../core/types'
import type { BackgroundConfig, BackgroundReport } from '../platform/types'

export interface RunnerResponse {
  ok: boolean
  json(): Promise<unknown>
  text(): Promise<string>
}

export interface RunnerEnv {
  fetch(url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<RunnerResponse>
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
  notify(n: { id: number; title: string; body: string; actionTypeId?: string }): void
  now(): number
}

type Start = BackgroundReport['starts'][number]

interface Fired {
  run: string
  account: string
  at: number
  sessionId?: string
  sessionUrl?: string
}

interface Pending {
  key: string
  routine: string
  due: number
  job: string
}

interface JobMeta {
  kind: CloudJob['kind']
  title: string
  routineId?: string
  origin: string
}

interface State {
  scope: string
  head: string | null
  trees: Record<string, string | null>
  docs: Record<string, { sha: string; text: string }>
  inbox: Record<string, { run: string; sha: string }>
  marks: string[]
  pending: Pending[]
  done: string[]
  blocks: Record<string, number>
  runs: Record<string, string>
  notified: string[]
  jobs: Record<string, JobMeta>
  reminded?: string
}

type Shared = Pick<Settings, 'quietFrom' | 'quietTo' | 'notify' | 'planRemindAt'> & Partial<Pick<Settings, 'onboarded' | 'pauseAll' | 'workWhere' | 'distribution' | 'cloudKeepAliveMin'>>

interface View {
  routines: Routine[]
  accounts: Account[]
  usage: Record<string, AccountUsage>
  settings: Shared | null
  devices: Record<string, Device>
}

interface TreeList {
  tree: TreeEntry[]
}

interface Gh {
  get<T>(path: string): Promise<T>
  blob(sha: string): Promise<string>
  file(path: string): Promise<string | null>
  put(path: string, text: string, message: string): Promise<boolean>
}

const CONFIG = 'config'
const STATE = 'state'
const STARTS = 'starts'
const API = 'https://api.github.com'
const CATCH_UP_MS = 24 * 3_600_000
const BLOCK_MS = 30 * 60_000
const KEEP = 200
const TRIES = 3
const DOCS = ['routines.json', 'accounts.json', 'settings.json']

class Offline extends Error {}

const scopeOf = (c: BackgroundConfig) => `${c.repo}\n${c.branch}\n${c.device}`
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')
const json = (v: unknown) => JSON.stringify(v, null, 2)

function fresh(scope: string): State {
  return { scope, head: null, trees: {}, docs: {}, inbox: {}, marks: [], pending: [], done: [], blocks: {}, runs: {}, notified: [], jobs: {} }
}

function parse<T>(text: string | null | undefined): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

function remember(list: string[], key: string): void {
  list.push(key)
  list.splice(0, Math.max(0, list.length - KEEP))
}

const startsOf = (env: RunnerEnv) => parse<Start[]>(env.get(STARTS)) ?? []

export function configure(env: RunnerEnv, config: Partial<BackgroundConfig> | null): BackgroundReport {
  const report = { starts: startsOf(env) }
  env.remove(STARTS)
  if (config?.repo && config.branch && config.github && config.device) {
    const next = config as BackgroundConfig
    env.set(CONFIG, JSON.stringify(next))
    if (parse<State>(env.get(STATE))?.scope !== scopeOf(next)) env.set(STATE, JSON.stringify(fresh(scopeOf(next))))
  } else {
    env.remove(CONFIG)
    env.remove(STATE)
  }
  return report
}

export async function check(env: RunnerEnv): Promise<void> {
  const config = parse<BackgroundConfig>(env.get(CONFIG))
  if (!config) return
  const saved = parse<State>(env.get(STATE))
  const st = saved?.scope === scopeOf(config) ? saved : fresh(scopeOf(config))
  const gh = github(env, config)
  const now = env.now()
  try {
    await refresh(gh, config, st)
    const v = view(st)
    await runRoutines(env, gh, config, st, v, now)
    await notifyResults(env, gh, config, st, v, now)
    await remindPlan(env, gh, config, st, v, now)
  } catch (e) {
    if (!(e instanceof Offline)) throw e
  } finally {
    for (const id of Object.keys(st.jobs)) if (!st.inbox[id]) delete st.jobs[id]
    for (const [id, until] of Object.entries(st.blocks)) if (until <= now) delete st.blocks[id]
    env.set(STATE, JSON.stringify(st))
  }
}

async function send(env: RunnerEnv, url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<RunnerResponse | null> {
  try {
    const res = await env.fetch(url, init)
    return res.ok ? res : null
  } catch {
    return null
  }
}

function github(env: RunnerEnv, c: BackgroundConfig): Gh {
  const base = `${API}/repos/${c.repo}`
  const headers = (raw = false): Record<string, string> => ({
    authorization: `Bearer ${c.github}`,
    accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
  })
  const raw = async (path: string) => {
    const res = await send(env, base + path, { method: 'GET', headers: headers(true) })
    return res ? res.text() : null
  }
  return {
    async get<T>(path: string) {
      const res = await send(env, base + path, { method: 'GET', headers: headers() })
      if (!res) throw new Offline()
      return (await res.json()) as T
    },
    async blob(sha) {
      const text = await raw(`/git/blobs/${sha}`)
      if (text === null) throw new Offline()
      return text
    },
    file: (path) => raw(`/contents/${encodePath(path)}?ref=${encodeURIComponent(c.branch)}`),
    async put(path, text, message) {
      const body = JSON.stringify({ message, content: toBase64(utf8(text)), branch: c.branch })
      return !!(await send(env, `${base}/contents/${encodePath(path)}`, { method: 'PUT', headers: { ...headers(), 'content-type': 'application/json' }, body }))
    },
  }
}

async function refresh(gh: Gh, c: BackgroundConfig, st: State): Promise<void> {
  const ref = await gh.get<{ object: { sha: string } }>(`/git/ref/heads/${encodePath(c.branch)}`)
  if (ref.object.sha === st.head) return
  const commit = await gh.get<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`)
  const root = await gh.get<TreeList>(`/git/trees/${commit.tree.sha}`)
  const dir = (name: string) => root.tree.find((e) => e.path === name && e.type === 'tree')?.sha ?? null
  await readState(gh, st, dir('state'))
  await readCloud(gh, st, dir('cloud'))
  st.head = ref.object.sha
}

async function readState(gh: Gh, st: State, sha: string | null): Promise<void> {
  if (st.trees.state === sha) return
  const wanted: [string, string][] = []
  if (sha) {
    const list = await gh.get<TreeList>(`/git/trees/${sha}`)
    for (const e of list.tree) if (e.type === 'blob' && DOCS.includes(e.path)) wanted.push([`state/${e.path}`, e.sha])
    const devices = list.tree.find((e) => e.path === 'devices' && e.type === 'tree')
    if (devices) for (const e of (await gh.get<TreeList>(`/git/trees/${devices.sha}`)).tree) if (e.type === 'blob') wanted.push([`state/devices/${e.path}`, e.sha])
  }
  const docs: State['docs'] = {}
  for (const [path, blob] of wanted) docs[path] = st.docs[path]?.sha === blob ? st.docs[path] : { sha: blob, text: await gh.blob(blob) }
  st.docs = docs
  st.trees.state = sha
}

async function readCloud(gh: Gh, st: State, sha: string | null): Promise<void> {
  if (st.trees.cloud === sha) return
  const inbox: State['inbox'] = {}
  const marks: string[] = []
  for (const e of sha ? (await gh.get<TreeList>(`/git/trees/${sha}?recursive=1`)).tree : []) {
    const job = /^inbox\/([\w-]+)\/([\w-]+)\.json$/.exec(e.path)
    const mark = /^inbox\/[\w-]+\/([\w-]+\.(?:cancel|moved))$/.exec(e.path)
    if (e.type === 'blob' && job) inbox[job[2]] = { run: job[1], sha: e.sha }
    else if (e.type === 'blob' && mark) marks.push(mark[1])
  }
  st.inbox = inbox
  st.marks = marks
  st.trees.cloud = sha
}

function view(st: State): View {
  const accounts = parse<{ accounts: Account[]; usage: Record<string, AccountUsage> }>(st.docs['state/accounts.json']?.text)
  const devices: Record<string, Device> = {}
  for (const [path, doc] of Object.entries(st.docs)) {
    const device = path.startsWith('state/devices/') ? parse<Device>(doc.text) : null
    if (device) devices[device.id] = device
  }
  const settings = parse<Partial<Shared>>(st.docs['state/settings.json']?.text)
  return {
    routines: parse<Routine[]>(st.docs['state/routines.json']?.text) ?? [],
    accounts: accounts?.accounts ?? [],
    usage: accounts?.usage ?? {},
    settings: settings && { quietFrom: '00:00', quietTo: '00:00', planRemindAt: REMIND_AT, ...settings, notify: { ...NOTIFY, ...settings.notify } },
    devices,
  }
}

async function runRoutines(env: RunnerEnv, gh: Gh, c: BackgroundConfig, st: State, v: View, now: number): Promise<void> {
  if (!v.settings?.onboarded || v.settings.pauseAll) return
  for (const p of st.pending.filter((x) => now - x.due > CATCH_UP_MS)) drop(st, p)
  if (!pcOnline(v.devices, now)) {
    for (const r of v.routines) {
      if (!r.enabled || r.deletedAt || r.runOn === 'pc' || (r.runOn === 'auto' && v.settings.workWhere === 'pc')) continue
      const due = previousRun(r.schedule, now)
      if (due === null || due <= Math.max(r.lastRunAt ?? 0, r.createdAt, r.updatedAt) || now - due > CATCH_UP_MS) continue
      const key = `routine-${r.id}-${due}`
      if (st.done.includes(key) || st.pending.some((p) => p.key === key)) continue
      const mine = await claim(gh, key, due, `${c.device}:bg`, now)
      if (mine) st.pending.push({ key, routine: r.id, due, job: `job-${r.id.replace(/[^\w-]/g, '')}-${due.toString(36)}` })
      else if (mine === false) remember(st.done, key)
    }
  }
  if (st.pending.length) await dispatch(env, gh, c, st, v, now)
}

function drop(st: State, p: Pending): void {
  st.pending = st.pending.filter((x) => x !== p)
  remember(st.done, p.key)
}

async function claim(gh: Gh, key: string, at: number, device: string, now: number): Promise<boolean | null> {
  const path = `claims/${utcDay(at)}/${key}.json`
  if (await gh.put(path, JSON.stringify({ device, at: now }), 'ensemble: claim')) return true
  const held = parse<{ device?: string }>(await gh.file(path))
  return held ? held.device === device : null
}

async function ensure(gh: Gh, path: string, text: string): Promise<boolean> {
  for (let i = 0; i < TRIES; i++) {
    if ((await gh.put(path, text, 'ensemble: cloud')) || (await gh.file(path)) !== null) return true
  }
  return false
}

async function dispatch(env: RunnerEnv, gh: Gh, c: BackgroundConfig, st: State, v: View, now: number): Promise<void> {
  let fired: Fired | null = null
  let info = false
  for (const p of [...st.pending]) {
    const r = v.routines.find((x) => x.id === p.routine)
    if (!r || r.deletedAt || (!r.enabled && r.schedule.type !== 'once') || st.inbox[p.job]) {
      drop(st, p)
      continue
    }
    fired ??= await fire(env, c, st, v, now)
    if (!fired) return
    const run: RunInfo = { run: fired.run, account: fired.account, device: c.device, firedAt: fired.at, keepAliveMin: v.settings?.cloudKeepAliveMin ?? 10, sessionId: fired.sessionId, sessionUrl: fired.sessionUrl }
    info ||= await ensure(gh, runInfoPath(fired.run), json(run))
    if (!info) return
    const prompt = r.builtin ? c.prompts[r.builtin] : r.prompt
    const job: CloudJob = { id: p.job, run: fired.run, kind: 'routine', title: r.title, prompt, system: c.system, threadId: r.threadId, routineId: r.id, origin: c.device, createdAt: fired.at }
    if (!(await ensure(gh, jobPath(fired.run, p.job), json(job)))) return
    st.inbox[p.job] = { run: fired.run, sha: '' }
    st.jobs[p.job] = { kind: 'routine', title: r.title, routineId: r.id, origin: c.device }
    drop(st, p)
  }
}

function usageHere(env: RunnerEnv, st: State, v: View, c: BackgroundConfig, now: number): Record<string, AccountUsage> {
  const day = utcDay(now)
  const starts = startsOf(env)
  const out: Record<string, AccountUsage> = {}
  for (const a of v.accounts) {
    const u = v.usage[a.id] ?? emptyUsage()
    const count = starts.filter((s) => s.account === a.id && utcDay(s.at) === day).length
    const blocked = Math.max(u.cloudBlockedUntil ?? 0, st.blocks[a.id] ?? 0)
    out[a.id] = { ...u, cloudBlockedUntil: blocked > now ? blocked : null, cloudStarts: { ...u.cloudStarts, [`${c.device}:bg`]: { day, count } } }
  }
  return out
}

async function fire(env: RunnerEnv, c: BackgroundConfig, st: State, v: View, now: number): Promise<Fired | null> {
  const usable = (a: Account) => !a.deletedAt && !!a.cloud?.routineId && !!c.routines[a.id]
  for (let i = 0; i < v.accounts.length; i++) {
    const choice = pickAccount(v.accounts, usageHere(env, st, v, c, now), { engine: 'cloud', now, distribution: v.settings?.distribution ?? 'subscriptions-first', usable, recentRuns: {} })
    if (!('account' in choice)) return null
    const a = choice.account
    const run = uid('r')
    const res = await send(env, fireUrl(a.cloud!.routineId), {
      method: 'POST',
      headers: { authorization: `Bearer ${c.routines[a.id]}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'content-type': 'application/json' },
      body: JSON.stringify({ text: firePayload(run, c.branch) }),
    })
    if (!res) {
      st.blocks[a.id] = now + BLOCK_MS
      continue
    }
    env.set(STARTS, JSON.stringify([...startsOf(env), { account: a.id, at: now }]))
    const data = ((await res.json().catch(() => null)) ?? {}) as { claude_code_session_id?: string; claude_code_session_url?: string }
    return { run, account: a.id, at: now, sessionId: data.claude_code_session_id, sessionUrl: data.claude_code_session_url }
  }
  return null
}

async function notifyResults(env: RunnerEnv, gh: Gh, c: BackgroundConfig, st: State, v: View, now: number): Promise<void> {
  const heads = new Map<string, string>()
  for (const r of await gh.get<{ ref: string; object: { sha: string } }[]>(`/git/matching-refs/heads/${encodePath(RUN_PREFIX)}`)) {
    const run = runOf(r.ref.replace(/^refs\/heads\//, ''))
    if (run) heads.set(run, r.object.sha)
  }
  for (const [run, head] of heads) {
    if (st.runs[run] === head) continue
    const jobs = Object.keys(st.inbox).filter((id) => st.inbox[id].run === run && !st.notified.includes(id) && !c.seen.includes(id))
    if (jobs.length) {
      const commit = await gh.get<{ tree: { sha: string } }>(`/git/commits/${head}`)
      const tree = parseRunTree((await gh.get<TreeList>(`/git/trees/${commit.tree.sha}?recursive=1`)).tree).jobs
      for (const id of jobs) {
        const result = tree[id]?.result
        if (!result) continue
        await notifyJob(env, gh, c, st, v, id, result, now)
        remember(st.notified, id)
      }
    }
    st.runs[run] = head
  }
  for (const run of Object.keys(st.runs)) if (!heads.has(run)) delete st.runs[run]
}

async function notifyJob(env: RunnerEnv, gh: Gh, c: BackgroundConfig, st: State, v: View, id: string, resultSha: string, now: number): Promise<void> {
  const meta = await jobMeta(gh, st, id)
  if (!meta || meta.kind === 'probe' || (meta.origin !== c.device && meta.kind !== 'routine')) return
  if (st.marks.includes(`${id}.cancel`) || st.marks.includes(`${id}.moved`)) return
  const result = parse<RunResult>(await gh.blob(resultSha))
  const s = v.settings
  if (!result || !s || now - result.at > CATCH_UP_MS) return
  const note = message(meta, result, v.routines.find((r) => r.id === meta.routineId), c)
  if (!note || !s.notify[note.kind] || inQuietHours(s.quietFrom, s.quietTo, now)) return
  env.notify({ id: notificationId(`cloud-${id}`), title: note.title, body: note.body })
}

async function jobMeta(gh: Gh, st: State, id: string): Promise<JobMeta | null> {
  if (st.jobs[id]) return st.jobs[id]
  const job = parse<CloudJob>(await gh.blob(st.inbox[id].sha))
  if (!job) return null
  st.jobs[id] = { kind: job.kind, title: job.title, routineId: job.routineId, origin: job.origin }
  return st.jobs[id]
}

function message(meta: JobMeta, result: RunResult, routine: Routine | undefined, c: BackgroundConfig): { kind: NotifyKind; title: string; body: string } | null {
  if (result.status === 'failed') return null
  if (meta.kind === 'routine') {
    const reply = parseReply(result.text)
    if (reply.quiet || (!reply.body && !reply.tasks.length)) return null
    return { kind: routine?.builtin === 'week' ? 'plan' : (routine?.builtin ?? 'checkin'), title: routine?.title ?? 'Ensemble', body: firstParagraph(reply.body) }
  }
  if (result.status === 'ask') return { kind: 'needs-you', title: c.texts.needsYou, body: firstParagraph(result.text) }
  if (meta.kind === 'task') return { kind: 'done', title: c.texts.taskDone.replace('{title}', meta.title), body: firstParagraph(result.text) }
  return { kind: 'done', title: c.texts.reply, body: firstParagraph(result.text) }
}

async function remindPlan(env: RunnerEnv, gh: Gh, c: BackgroundConfig, st: State, v: View, now: number): Promise<void> {
  const day = dayKey(now)
  if (!v.settings?.onboarded || !c.texts.plan || !st.trees.state || st.reminded === day || !reminderDue(v.settings, now)) return
  const note = reminder(await readPlan(gh, st.trees.state), now, c.texts.plan)
  st.reminded = day
  if (note) env.notify({ id: notificationId(`plan-${day}`), ...note, actionTypeId: 'plan' })
}

async function readPlan(gh: Gh, state: string): Promise<PlanState> {
  const list = async (sha?: string) => (sha ? (await gh.get<TreeList>(`/git/trees/${sha}`)).tree : [])
  const read = async <T>(e?: TreeEntry) => (e ? parse<T>(await gh.blob(e.sha)) : null)
  const root = await list(state)
  const entry = (path: string) => root.find((e) => e.path === path)
  const items: PlanItem[] = []
  for (const month of await list(entry('plan')?.sha)) items.push(...((await read<PlanItem[]>(month)) ?? []))
  const series = (await read<PlanSeries[]>(entry('series.json'))) ?? []
  return {
    plan: Object.fromEntries(items.map((i) => [i.id, i])),
    series: Object.fromEntries(series.map((x) => [x.id, x])),
    feeds: {},
    streak: (await read<Record<string, DayResult>>(entry('streak.json'))) ?? {},
  }
}
