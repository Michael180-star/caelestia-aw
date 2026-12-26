import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import planCode from 'virtual:cloud-plan'
import { uploadPath, withFiles } from '../../attachments'
import { addDays } from '../../plan/days'
import { feed, item, lesson, planState, series } from '../../plan/testkit'
import { planText } from '../../plan/text'
import { dayKey } from '../../time'
import { TOOL_SPECS } from '../../toolSpecs'

const script = readFileSync(new URL('./cloud.mjs', import.meta.url), 'utf8')
const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@localhost', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@localhost' }

let root = ''
let origin = ''
let device = ''
let session = ''
let env: NodeJS.ProcessEnv = {}

function git(cwd: string, ...args: string[]): string {
  const res = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`)
  return res.stdout.trim()
}

function deviceWrite(files: Record<string, string | Uint8Array>) {
  if (git(device, 'ls-remote', 'origin', 'main')) git(device, 'pull', '-q', 'origin', 'main')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(device, path)), { recursive: true })
    writeFileSync(join(device, path), text)
  }
  git(device, 'add', '-A')
  git(device, 'commit', '-q', '-m', 'ensemble: cloud')
  git(device, 'push', '-q', 'origin', 'main')
}

function cloud(...args: string[]): { out: string; code: number | null } {
  const res = spawnSync('node', ['.ensemble/cloud.mjs', ...args], { cwd: session, env, encoding: 'utf8' })
  return { out: res.stdout + res.stderr, code: res.status }
}

function cloudAsync(...args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn('node', ['.ensemble/cloud.mjs', ...args], { cwd: session, env })
    let out = ''
    child.stdout.on('data', (d: Buffer) => (out += d.toString()))
    child.stderr.on('data', (d: Buffer) => (out += d.toString()))
    child.on('close', () => resolve(out))
  })
}

const photo = Buffer.from([0xff, 0xd8, 0, 0x0d, 0x0a, 0xff, 0x0a])
const [PHOTO, OLD, PLAN] = [{ id: 'f1', name: 'Foto 1.jpg' }, { id: 'f0', name: 'alt.pdf' }, { id: 'f2', name: 'Plan.pdf' }]
const copyOf = (name: string, out: string) => readFileSync(out.match(new RegExp(`^- (/.*/${name})$`, 'm'))?.[1] ?? 'kein Pfad')
const today = dayKey(Date.now())
const plan = planState({
  items: [item({ id: 'p1', title: 'Zahnarzt', day: today, time: '15:00', fixed: true }), item({ id: 'p2', title: 'Gym', day: today, part: 'evening' }), item({ id: 'p3', title: 'Zimmer streichen' })],
  series: [series({ id: 's1', title: 'Training', days: [0, 1, 2, 3, 4, 5, 6], time: '18:00' })],
  feeds: [feed([lesson(addDays(today, 1), '08:00', '08:50', 'Mathematik')], { fetchedAt: Date.now() })],
  streak: { [addDays(today, -1)]: 'kept' },
})
const branchFile = (path: string) => git(origin, 'show', `claude/ensemble-r1:${path}`)
const job = (id: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ id, run: 'r1', kind: 'task', title: 'Wetter', prompt: `Prompt ${id}`, system: 'SYSTEM-A', threadId: 'main', taskId: 't1', origin: 'phone', createdAt: Date.now(), ...over })

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ensemble-cloud-'))
  origin = join(root, 'origin.git')
  device = join(root, 'device')
  session = join(root, 'session')
  const state = join(root, 'tmp')
  mkdirSync(state)
  env = { ...ENV, TMPDIR: state, ENSEMBLE_POLL_MS: '50', ENSEMBLE_WAIT_MS: '4000', ENSEMBLE_BEAT_MS: '60000' }
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  spawnSync('git', ['clone', '-q', origin, device], { env: ENV })
  git(device, 'checkout', '-q', '-b', 'main')
  deviceWrite({
    '.ensemble/cloud.mjs': script,
    '.ensemble/plan.mjs': planCode,
    '.ensemble/tools.json': JSON.stringify(TOOL_SPECS),
    'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna' }),
    'state/plan/2026-12.json': JSON.stringify([plan.plan.p1, plan.plan.p2]),
    'state/plan/2026-11.json': JSON.stringify([plan.plan.p3]),
    'state/series.json': JSON.stringify(Object.values(plan.series)),
    'state/feeds/untis.json': JSON.stringify(plan.feeds.untis),
    'state/streak.json': JSON.stringify(plan.streak),
    'state/tasks/t1.json': JSON.stringify({ id: 't1', title: 'Wetter', status: 'running', updatedAt: 1, summary: '' }),
    'state/routines.json': JSON.stringify([{ id: 'brief', title: 'Morgen-Brief', enabled: true, schedule: { type: 'daily', time: '07:30', days: [1] }, prompt: '' }]),
    'cloud/runs/r1.json': JSON.stringify({ run: 'r1', account: 'acc1', device: 'phone', firedAt: Date.now(), keepAliveMin: 0.02 }),
    [uploadPath(PHOTO)]: photo,
    'cloud/inbox/r1/j1.json': job('j1', { prompt: withFiles('Prompt j1', [PHOTO, OLD]) }),
  })
  spawnSync('git', ['clone', '-q', origin, session], { env: ENV })
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('cloud helper', () => {
  it('starts a run with the first job and its system prompt', () => {
    const { out, code } = cloud('start', 'lauf=r1 zweig=main')
    expect(code).toBe(0)
    expect(out).toContain('Auftrag j1')
    expect(out).toContain('SYSTEM-A')
    expect(out).toContain('Prompt j1')
    expect(out).toContain('Prüf dein Ergebnis')
    expect(JSON.parse(branchFile('alive.json'))).toMatchObject({ run: 'r1', current: 'j1', done: [], ended: false })
  })

  it('reports steps and passes notes from the human back', () => {
    expect(cloud('progress', 'j1', 'Suche', 'Daten').out).toContain('Schritt gemeldet')
    expect(JSON.parse(branchFile('progress/j1/1.json'))).toMatchObject({ n: 1, text: 'Suche Daten' })
    deviceWrite({ 'cloud/inbox/r1/j1.note-1.json': JSON.stringify({ text: 'Bitte auch morgen', at: Date.now() }) })
    expect(cloud('progress', 'j1', 'Weiter').out).toContain('Neue Nachricht vom Menschen: Bitte auch morgen')
    expect(cloud('progress', 'j1', 'Noch weiter').out).not.toContain('Neue Nachricht')
  })

  it('lays out attached files so that the session can open them', () => {
    const { out } = cloud('start', 'lauf=r1 zweig=main')
    expect(copyOf('Foto 1.jpg', out)).toEqual(photo)
    expect(out).toContain('- alt.pdf (nicht mehr da)')
    const pdf = Buffer.from('%PDF-1.7')
    deviceWrite({ [uploadPath(PLAN)]: pdf, 'cloud/inbox/r1/j1.note-2.json': JSON.stringify({ text: withFiles('Und das hier', [PLAN]), at: Date.now() }) })
    expect(copyOf('Plan.pdf', cloud('progress', 'j1', 'Schaue nach').out)).toEqual(pdf)
  })

  it('checks tools, answers read tools itself and records the rest', () => {
    expect(cloud('tool', 'j1', 'remember', '{"fact": 1, "topic": "profil"}').out).toContain('Feld fact muss vom Typ string sein')
    expect(cloud('tool', 'j1', 'fly', '{}').out).toContain('Unbekanntes Werkzeug fly')
    expect(cloud('tool', 'j1', 'remember', '{"fact": "Mag Tee", "topic": "vorlieben"}').out).toContain('Vorgemerkt')
    expect(JSON.parse(branchFile('out/j1/tools/1.json'))).toMatchObject({ n: 1, name: 'remember', input: { fact: 'Mag Tee', topic: 'vorlieben' } })
    expect(JSON.parse(cloud('tool', 'j1', 'list_tasks', '{}').out)).toEqual([{ id: 't1', title: 'Wetter', status: 'running', summary: '' }])
    expect(cloud('tool', 'j1', 'list_routines', '{}').out).toContain('Morgen-Brief')
    expect(cloud('tools').out).toContain('create_task:')
  })

  it('reads the plan like a device would, in the time zone of the human', () => {
    const before = planText(plan, Date.now(), { days: 3 })
    const res = spawnSync('node', ['.ensemble/cloud.mjs', 'tool', 'j1', 'list_plan', '{"days": 3}'], { cwd: session, env: { ...env, TZ: 'Asia/Tokyo' }, encoding: 'utf8' })
    expect([before, planText(plan, Date.now(), { days: 3 })]).toContain(res.stdout.trimEnd())
    expect(res.stdout).toContain('[p1] 15:00: Zahnarzt (fest)')
  })

  it('says at once what a change of the plan will do, and queues it for a device', () => {
    const changes = JSON.stringify([{ do: 'set', id: 'p2', day: addDays(today, 1) }, { do: 'remove', id: 'p1' }, { do: 'add', title: 'Kino', day: today }])
    const { out } = cloud('tool', 'j1', 'change_plan', JSON.stringify({ changes }))
    expect(out).toContain('[p2] Gym: jetzt ')
    expect(out).toMatch(/^- neu: Kino, /m)
    expect(out).toContain('„Zahnarzt“ ist fest')
    expect(out).toContain('Vorgemerkt')
    expect(JSON.parse(branchFile('out/j1/tools/2.json'))).toMatchObject({ n: 2, name: 'change_plan', input: { changes } })
    const refused = cloud('tool', 'j1', 'change_plan', JSON.stringify({ changes: '[{"do":"remove","id":"p1"}]' })).out
    expect(refused).toContain('Nicht geändert')
    expect(refused).not.toContain('Vorgemerkt')
    expect(() => branchFile('out/j1/tools/3.json')).toThrow()
  })

  it('beats while a job runs, silently, from any folder and only when a beat is due', () => {
    const head = () => git(origin, 'rev-parse', 'claude/ensemble-r1')
    const beat = (extra: NodeJS.ProcessEnv = {}) => spawnSync('node', [join(session, '.ensemble/cloud.mjs'), 'beat'], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8' })
    const before = head()
    expect(beat()).toMatchObject({ status: 0, stdout: '', stderr: '' })
    expect(head()).toBe(before)
    expect(beat({ ENSEMBLE_BEAT_MS: '1' })).toMatchObject({ status: 0, stdout: '', stderr: '' })
    expect(head()).not.toBe(before)
    expect(JSON.parse(branchFile('alive.json'))).toMatchObject({ current: 'j1', ended: false })
    const file = join(root, 'tmp', 'ensemble-cloud.json')
    const state = readFileSync(file, 'utf8')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(state), beat: Date.now() - 7 * 3_600_000 }))
    const after = head()
    expect(beat({ ENSEMBLE_BEAT_MS: '1' })).toMatchObject({ status: 0, stdout: '' })
    writeFileSync(file, state)
    expect(head()).toBe(after)
    expect(beat({ ENSEMBLE_BEAT_MS: '1', TMPDIR: join(root, 'leer') })).toMatchObject({ status: 0, stdout: '', stderr: '' })
  })

  it('hands over files and the answer', () => {
    writeFileSync(join(session, 'bericht.md'), '# Bericht')
    expect(cloud('file', 'j1', 'bericht.md').out).toContain('Datei bericht.md abgegeben')
    expect(branchFile('out/j1/files/bericht.md')).toBe('# Bericht')
    writeFileSync(join(session, 'antwort.md'), 'Fertig: Sonne.\n')
    const at = Date.now()
    deviceWrite({ [`cloud/inbox/r1/j1.note-${at}.json`]: JSON.stringify({ text: 'Und mit Quellen', at }) })
    const held = cloud('done', 'j1', 'antwort.md').out
    expect(held).toContain('Neue Nachricht vom Menschen: Und mit Quellen')
    expect(held).toContain('erneut mit done')
    expect(spawnSync('git', ['show', 'claude/ensemble-r1:out/j1/result.json'], { cwd: origin }).status).not.toBe(0)
    expect(cloud('done', 'j1', 'antwort.md').out).toContain('next')
    expect(JSON.parse(branchFile('out/j1/result.json'))).toMatchObject({ status: 'done', text: 'Fertig: Sonne.', notes: at })
    expect(JSON.parse(branchFile('alive.json'))).toMatchObject({ current: null, done: ['j1'] })
    expect(cloud('done', 'j1', 'antwort.md').out).toContain('schon abgeschlossen')
  })

  it('waits for the next job, skips cancelled ones and ends after the keep-alive', async () => {
    const waiting = cloudAsync('next')
    await new Promise((r) => setTimeout(r, 300))
    deviceWrite({ 'cloud/inbox/r1/j2.json': job('j2', { kind: 'chat', title: '' }), 'cloud/inbox/r1/j3.json': job('j3'), 'cloud/inbox/r1/j3.cancel': '{}' })
    const out = await waiting
    expect(out).toContain('Auftrag j2')
    expect(out).not.toContain('SYSTEM-A')
    expect(cloud('next').out).toContain('noch offen')
    writeFileSync(join(session, 'a2.md'), 'Hallo!')
    deviceWrite({ 'cloud/inbox/r1/j4.json': job('j4') })
    cloud('done', 'j2', 'a2.md')
    expect(await cloudAsync('next')).toContain('Auftrag j4')
    deviceWrite({ 'cloud/inbox/r1/j4.moved': '{}' })
    expect(cloud('done', 'j4', 'a2.md').out).toContain('ABBRUCH')
    expect(spawnSync('git', ['show', 'claude/ensemble-r1:out/j4/result.json'], { cwd: origin }).status).not.toBe(0)
    const end = await cloudAsync('next')
    expect(end).toContain('ENDE')
    expect(JSON.parse(branchFile('alive.json'))).toMatchObject({ ended: true, done: ['j1', 'j2', 'j4'] })
    expect(git(origin, 'log', '--format=%s', 'claude/ensemble-r1').split('\n').every((s) => s === 'ensemble: cloud')).toBe(true)
    expect(git(origin, 'rev-list', '--max-parents=0', 'claude/ensemble-r1').split('\n')).toHaveLength(1)
  })
})
