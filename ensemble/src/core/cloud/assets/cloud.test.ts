import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import planCode from 'virtual:cloud-plan'
import teamCode from 'virtual:cloud-team'
import { uploadPath, withFiles } from '../../attachments'
import { addDays } from '../../plan/days'
import { feed, item, lesson, planState, series } from '../../plan/testkit'
import { planText } from '../../plan/text'
import { account } from '../../testkit'
import { dayKey } from '../../time'
import { TOOL_SPECS } from '../../toolSpecs'
import guide from '../../learn/assets/LERNEN.md?raw'

const script = readFileSync(new URL('./cloud.mjs', import.meta.url), 'utf8')
const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@localhost', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@localhost' }

const GH = `#!/usr/bin/env node
const { readFileSync, writeFileSync, existsSync } = require('node:fs')
const file = require('node:path').join(__dirname, '..', 'gh.json')
const world = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { pulls: [], comments: {}, refuse: false }
const args = process.argv.slice(2)
const path = args.find((a) => a.startsWith('repos/')).replace(/^repos\\/[^/]+\\/origin\\//, '')
const method = args[args.indexOf('-X') + 1]
const body = args.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null
const reply = (value) => (writeFileSync(file, JSON.stringify(world)), console.log(JSON.stringify(value)))
if (world.refuse) {
  console.error('gh: Resource not accessible by integration (HTTP 403)')
  process.exit(1)
}
if (method === 'POST' && path === 'pulls') reply({ number: world.pulls.push({ ...body, state: 'open' }), html_url: 'https://github.test/pull/' + world.pulls.length })
else if (method === 'PATCH') reply(Object.assign(world.pulls[path.split('/')[1] - 1], body))
else reply(world.comments[path.split('/')[1]] ?? [])
`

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
const branchFile = (path: string, run = 'r1') => git(origin, 'show', `claude/ensemble-${run}:${path}`)
const job = (id: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ id, run: 'r1', kind: 'task', title: 'Wetter', prompt: `Prompt ${id}`, system: 'SYSTEM-A', threadId: 'main', taskId: 't1', origin: 'phone', createdAt: Date.now(), ...over })

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ensemble-cloud-'))
  origin = join(root, 'origin.git')
  device = join(root, 'device')
  session = join(root, 'session')
  const state = join(root, 'tmp')
  mkdirSync(state)
  mkdirSync(join(root, 'bin'))
  writeFileSync(join(root, 'bin', 'gh'), GH, { mode: 0o755 })
  env = { ...ENV, TMPDIR: state, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`, ENSEMBLE_POLL_MS: '50', ENSEMBLE_WAIT_MS: '4000', ENSEMBLE_BEAT_MS: '60000' }
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  spawnSync('git', ['clone', '-q', origin, device], { env: ENV })
  git(device, 'checkout', '-q', '-b', 'main')
  deviceWrite({
    '.ensemble/cloud.mjs': script,
    '.ensemble/plan.mjs': planCode,
    '.ensemble/team.mjs': teamCode,
    '.ensemble/tools.json': JSON.stringify(TOOL_SPECS),
    'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna' }),
    'state/plan/2026-12.json': JSON.stringify([plan.plan.p1, plan.plan.p2]),
    'state/plan/2026-11.json': JSON.stringify([plan.plan.p3]),
    '.ensemble/LERNEN.md': guide,
    'memory/lernen.md': '# Lernen\n- Mehr Rechnungen (2026-01-02)\n',
    'state/learn/subjects.json': JSON.stringify([{ id: 'f1', name: 'AC', createdAt: 1, updatedAt: 1 }]),
    'state/learn/sets/l1.json': JSON.stringify({ id: 'l1', subject: 'f1', title: 'Säuren', sources: [], sheet: '', tasks: [{ id: 'aaaa', topic: 'Grundlagen', kind: 'card', ask: 'Was gibt eine Säure ab?', answer: 'Ein Proton' }], createdAt: 1, updatedAt: 1 }),
    'state/learn/progress/l1.json': JSON.stringify({ aaaa: { s: 10, d: 5, last: Date.now(), reps: 3, lapses: 0, hits: 3 } }),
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
    const learning = ['AC: bereit zu 100 %, 0 fällig, 0 neu']
    const before = planText(plan, Date.now(), { days: 3 }, learning)
    const res = spawnSync('node', ['.ensemble/cloud.mjs', 'tool', 'j1', 'list_plan', '{"days": 3}'], { cwd: session, env: { ...env, TZ: 'Asia/Tokyo' }, encoding: 'utf8' })
    expect([before, planText(plan, Date.now(), { days: 3 }, learning)]).toContain(res.stdout.trimEnd())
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

  it('hands out the learning guide and the level, without bothering a device', () => {
    const text = cloud('tool', 'j1', 'learn_guide').out
    expect(text).toContain('# LERNEN.md')
    expect(text).toContain('- Mehr Rechnungen (2026-01-02)')
    expect(text).toContain('Fächer in Ensemble: AC')
    expect(cloud('tool', 'j1', 'list_learning').out).toContain('- [l1] Säuren: 1 Aufgabe, 1 schon geübt')
    expect(cloud('tool', 'j1', 'list_learning', '{"set": "l1"}').out).toContain('### Karte #aaaa')
    expect(() => branchFile('out/j1/tools/3.json')).toThrow()
  })

  it('checks a study set at once and queues its text for a device', () => {
    writeFileSync(join(session, 'lernset.md'), '# Säuren\nFach: AC\n\n## Grundlagen\n\n### Karte\nWas nimmt eine Base auf?\n= Ein Proton\n\n### Karte\nOhne Antwort')
    const { out } = cloud('tool', 'j1', 'save_study_set', '{"file": "lernset.md"}')
    expect(out).toContain('1 Aufgabe ist in Ordnung')
    expect(out).toContain('- Aufgabe 2 (Karte, Zeile 10): Die Antwort fehlt.')
    expect(out).toContain('Vorgemerkt')
    expect(JSON.parse(branchFile('out/j1/tools/3.json'))).toMatchObject({ name: 'save_study_set', input: { text: expect.stringContaining('Was nimmt eine Base auf?') } })
    expect(JSON.parse(branchFile('out/j1/tools/3.json')).input).not.toHaveProperty('file')
    for (const [input, answer] of [['{"file": "weg.md"}', 'weg.md'], ['{"text": "nur Text"}', 'Nichts gespeichert'], ['{"file": "lernset.md", "set": "l9"}', 'Das Lernset l9 gibt es nicht']]) {
      const refused = cloud('tool', 'j1', 'save_study_set', input).out
      expect(refused).toContain(answer)
      expect(refused).not.toContain('Vorgemerkt')
    }
    rmSync(join(session, 'lernset.md'))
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

interface World {
  pulls: { title: string; body: string; head: string; base: string; state: string }[]
  comments: Record<string, { id: number; body: string; user: { type: string }; created_at: string }[]>
  refuse: boolean
}

describe('ChatGPT as helper of Claude in the cloud', () => {
  const file = () => join(root, 'gh.json')
  const world = (): World => (existsSync(file()) ? (JSON.parse(readFileSync(file(), 'utf8')) as World) : { pulls: [], comments: {}, refuse: false })
  const change = (update: (w: World) => void) => {
    const w = world()
    update(w)
    writeFileSync(file(), JSON.stringify(w))
  }
  const says = (pull: number, body: string) =>
    change((w) => (w.comments[pull] = [...(w.comments[pull] ?? []), { id: Date.now(), body, user: { type: 'User' }, created_at: new Date().toISOString() }]))
  const steps = (id: string) =>
    git(origin, 'ls-tree', '-r', '--name-only', 'claude/ensemble-r2', '--', `progress/${id}/`).split('\n').filter(Boolean).map((path) => (JSON.parse(branchFile(path, 'r2')) as { text: string }).text)
  const brief = (text: string) => writeFileSync(join(session, 'auftrag.md'), text)
  const gpt = account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: 1 } })
  const setUp = (executor: boolean) =>
    deviceWrite({ 'state/accounts.json': JSON.stringify({ accounts: [gpt], usage: {} }), 'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de', executor }) })
  const start = (run = 'r2') => cloud('start', `lauf=${run} zweig=main`).out

  beforeAll(() => {
    setUp(false)
    deviceWrite({
      'cloud/runs/r2.json': JSON.stringify({ run: 'r2', account: 'acc1', device: 'phone', firedAt: Date.now(), keepAliveMin: 0.02 }),
      'cloud/inbox/r2/k1.json': job('k1', { run: 'r2', prompt: withFiles('Vergleiche Fahrräder', [PHOTO]) }),
    })
  })

  it('is offered for tasks once it is ready and wanted', () => {
    expect(start()).not.toContain('ChatGPT')
    brief('Sammle Preise.')
    expect(cloud('chatgpt', 'k1', 'auftrag.md').out).toContain('Erledige es selbst')
    expect(world().pulls).toEqual([])
    setUp(true)
    expect(start()).toContain('node .ensemble/cloud.mjs chatgpt k1 ')
  })

  it('gets its part as a pull request that explains everything', () => {
    const photoHere = /(\/\S+\/Foto 1\.jpg)/.exec(start())?.[1]
    brief(`Sammle Preise zu dem Rad auf ${photoHere}.`)
    const { out, code } = cloud('chatgpt', 'k1', 'auftrag.md', 'Preise', 'sammeln')
    expect(code).toBe(0)
    expect(out).toContain('node .ensemble/cloud.mjs antwort k1 1')
    expect(world().pulls).toHaveLength(1)
    const [pull] = world().pulls
    expect(pull).toMatchObject({ title: 'Ensemble: Preise sammeln', head: 'claude/gpt-r2-1', base: 'main', state: 'open' })
    for (const part of ['ENSEMBLE-START r2-1', `Sammle Preise zu dem Rad auf <${uploadPath(PHOTO)}>.`]) expect(pull.body).toContain(part)
    expect(git(origin, 'diff', '--name-only', 'main', 'claude/gpt-r2-1')).toBe('auftraege/r2-1.md')
    expect(steps('k1')).toEqual(['ChatGPT übernimmt: Preise sammeln'])
  })

  it('is waited for, and its answer comes with its files', async () => {
    const waiting = cloudAsync('antwort', 'k1', '1')
    await new Promise((r) => setTimeout(r, 300))
    says(1, 'ENSEMBLE-START r2-1')
    git(device, 'fetch', '-q', 'origin', 'claude/gpt-r2-1')
    git(device, 'checkout', '-q', '-B', 'gpt', 'FETCH_HEAD')
    mkdirSync(join(device, 'antwort'))
    writeFileSync(join(device, 'antwort', 'bild.jpg'), photo)
    git(device, 'add', '-A')
    git(device, 'commit', '-q', '-m', 'bild')
    git(device, 'push', '-q', 'origin', 'gpt:claude/gpt-r2-1')
    git(device, 'checkout', '-q', 'main')
    says(1, 'ENSEMBLE-ANTWORT r2-1 FERTIG\nDrei Läden, der billigste hat 499 Euro.\n\n````ensemble-datei preise.csv\nLaden;Preis\n````')
    const out = await waiting
    expect(out).toContain('Drei Läden, der billigste hat 499 Euro.')
    expect(out).toContain('Prüf es')
    expect(copyOf('preise.csv', out).toString()).toBe('Laden;Preis\n')
    expect(copyOf('bild.jpg', out)).toEqual(photo)
    expect(world().pulls[0].state).toBe('closed')
    expect(steps('k1')).toEqual(['ChatGPT übernimmt: Preise sammeln', 'ChatGPT ist fertig: Preise sammeln'])
    expect(cloud('antwort', 'k1', '1').out).toContain('Drei Läden')
  })

  it('may ask back or give up, then Claude knows what to do', () => {
    brief('Buch aussuchen')
    cloud('chatgpt', 'k1', 'auftrag.md', 'Buch')
    says(2, 'ENSEMBLE-ANTWORT r2-2 FRAGE\nWelches Alter?')
    expect(cloud('antwort', 'k1', '2').out).toMatch(/Welches Alter\?[\s\S]*noch einmal/)
    cloud('chatgpt', 'k1', 'auftrag.md', 'Buch')
    says(3, 'ENSEMBLE-ANTWORT r2-3 FEHLER\nKein Zugriff.')
    expect(cloud('antwort', 'k1', '3').out).toMatch(/Kein Zugriff\.[\s\S]*Erledige es selbst/)
  })

  it('does not keep Claude from hearing the human', () => {
    cloud('chatgpt', 'k1', 'auftrag.md', 'Buch')
    deviceWrite({ 'cloud/inbox/r2/k1.note-1.json': JSON.stringify({ text: 'Nur bis 400 Euro', at: Date.now() }) })
    const { out } = cloud('antwort', 'k1', '4')
    expect(out).toContain('Neue Nachricht vom Menschen: Nur bis 400 Euro')
    expect(out).toContain('node .ensemble/cloud.mjs antwort k1 4')
    env.ENSEMBLE_WAIT_MS = '200'
    expect(cloud('antwort', 'k1', '4').out).toContain('NOCH NICHTS')
    env.ENSEMBLE_WAIT_MS = '4000'
  })

  it('is not asked again in a run in which it never started, and the devices hear about it', () => {
    env.ENSEMBLE_GPT_START_MS = '1'
    const { out } = cloud('antwort', 'k1', '4')
    expect(out).toContain('nicht angefangen')
    expect(out).toContain('Erledige es selbst')
    expect(world().pulls[3].state).toBe('closed')
    delete env.ENSEMBLE_GPT_START_MS
    expect(cloud('chatgpt', 'k1', 'auftrag.md', 'Buch').out).toContain('Erledige es selbst')
    writeFileSync(join(session, 'antwort.md'), 'Das zweite Rad.')
    cloud('done', 'k1', 'antwort.md')
    expect(JSON.parse(branchFile('out/k1/result.json', 'r2'))).toMatchObject({ status: 'done', silent: { account: 'gpt', url: 'https://github.test/pull/4' } })
  })

  it('is called off when its part is no longer needed', () => {
    deviceWrite({
      'cloud/runs/r3.json': JSON.stringify({ run: 'r3', account: 'acc1', device: 'phone', firedAt: Date.now(), keepAliveMin: 0.02 }),
      'cloud/inbox/r3/m1.json': job('m1', { run: 'r3' }),
      'cloud/inbox/r3/m2.json': job('m2', { run: 'r3', createdAt: Date.now() + 1 }),
      'cloud/inbox/r3/m3.json': job('m3', { run: 'r3', createdAt: Date.now() + 2 }),
    })
    start('r3')
    cloud('chatgpt', 'm1', 'auftrag.md', 'Eins')
    cloud('done', 'm1', 'antwort.md')
    expect(world().pulls[4]).toMatchObject({ head: 'claude/gpt-r3-1', state: 'closed' })
    expect(JSON.parse(branchFile('out/m1/result.json', 'r3'))).not.toHaveProperty('silent')
    expect(cloud('next').out).toContain('Auftrag m2')
    cloud('chatgpt', 'm2', 'auftrag.md', 'Zwei')
    expect(world().pulls[5]).toMatchObject({ head: 'claude/gpt-r3-2', state: 'open' })
    deviceWrite({ 'cloud/inbox/r3/m2.cancel': '{}' })
    expect(cloud('antwort', 'm2', '2').out).toContain('ABBRUCH')
    expect(world().pulls[5].state).toBe('closed')
  })

  it('is left out for the rest of the run when GitHub refuses', () => {
    expect(cloud('next').out).toContain('cloud.mjs chatgpt m3 ')
    change((w) => (w.refuse = true))
    const { out, code } = cloud('chatgpt', 'm3', 'auftrag.md', 'Drei')
    expect(code).toBe(0)
    expect(out).toContain('HTTP 403')
    expect(out).toContain('Erledige es selbst')
    change((w) => (w.refuse = false))
    expect(cloud('chatgpt', 'm3', 'auftrag.md', 'Drei').out).toContain('Erledige es selbst')
    expect(start('r3')).not.toContain('chatgpt m3')
    expect(world().pulls).toHaveLength(6)
  })
})
