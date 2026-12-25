#!/usr/bin/env node
// Ensemble cloud helper. Runs inside a Claude Code session started by an Ensemble routine.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const STATE = join(tmpdir(), 'ensemble-cloud.json')
const POLL_MS = Number(process.env.ENSEMBLE_POLL_MS) || 10_000
const BEAT_MS = Number(process.env.ENSEMBLE_BEAT_MS) || 120_000
const WAIT_MS = Number(process.env.ENSEMBLE_WAIT_MS) || 540_000
const STALE_MS = 6 * 3_600_000
const MAX_FILE = 50 * 1024 * 1024
const ID = /^[A-Za-z0-9_-]+$/
const UPLOAD = /<uploads\/([\w-]+)\/(?!\.{1,2}>)([^<>/\\\n]+)>/g
const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Ensemble', GIT_AUTHOR_EMAIL: 'ensemble@localhost', GIT_COMMITTER_NAME: 'Ensemble', GIT_COMMITTER_EMAIL: 'ensemble@localhost' }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const json = (value) => JSON.stringify(value, null, 2)

function die(message) {
  process.stdout.write(`FEHLER: ${message}\n`)
  process.exit(1)
}

function git(args, { input, env = ENV, allowFail = false } = {}) {
  const res = spawnSync('git', args, { input, env, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 })
  if (res.status !== 0 && !allowFail) throw new Error(`git ${args[0]} fehlgeschlagen: ${(res.stderr || '').trim()}`)
  return res.status === 0 ? res.stdout.replace(/\n$/, '') : null
}

function retry(fn, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      return fn()
    } catch (e) {
      if (i >= tries - 1 || /\[rejected\]/.test(e.message)) throw e
      sleepSync(1000 * 2 ** i)
    }
  }
}

function load(required = true) {
  if (!existsSync(STATE)) {
    if (required) die('Kein Lauf aktiv. Starte zuerst mit node .ensemble/cloud.mjs start "<Inhalt von routine-fire-payload>".')
    return null
  }
  return JSON.parse(readFileSync(STATE, 'utf8'))
}

const save = (state) => writeFileSync(STATE, json(state))
const remote = (state) => `refs/remotes/origin/${state.base}`
const fetchBase = (state) => retry(() => git(['fetch', '-q', 'origin', `+refs/heads/${state.base}:${remote(state)}`]))
const show = (state, path) => git(['show', `${remote(state)}:${path}`], { allowFail: true })

function defaultBranch() {
  const head = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { allowFail: true })
  return head ? head.replace(/^origin\//, '') : 'main'
}

function readMany(state, paths) {
  if (!paths.length) return []
  const out = spawnSync('git', ['cat-file', '--batch'], { input: paths.map((p) => `${remote(state)}:${p}`).join('\n') + '\n', env: ENV, maxBuffer: 512 * 1024 * 1024 })
  const buf = out.stdout
  const texts = []
  let at = 0
  while (at < buf.length) {
    const nl = buf.indexOf(10, at)
    const header = buf.subarray(at, nl).toString()
    at = nl + 1
    const size = Number(header.split(' ')[2])
    if (header.endsWith('missing') || !Number.isFinite(size)) {
      texts.push(null)
      continue
    }
    texts.push(buf.subarray(at, at + size).toString('utf8'))
    at += size + 1
  }
  return texts
}

function list(state, dir) {
  const out = git(['ls-tree', '-r', '--name-only', remote(state), '--', `${dir}/`], { allowFail: true })
  return out ? out.split('\n').filter(Boolean).map((p) => p.slice(dir.length + 1)) : []
}

function unpack(state, text) {
  return text.replace(UPLOAD, (_, id, name) => {
    const copy = join(tmpdir(), `ensemble-${state.run}-uploads`, id, name)
    if (existsSync(copy)) return copy
    const blob = spawnSync('git', ['cat-file', 'blob', `${remote(state)}:uploads/${id}/${name}`], { env: ENV, maxBuffer: 512 * 1024 * 1024 })
    if (blob.status !== 0) return `${name} (nicht mehr da)`
    mkdirSync(dirname(copy), { recursive: true })
    writeFileSync(copy, blob.stdout)
    return copy
  })
}

function setFile(state, path, text) {
  state.files[path] = git(['hash-object', '-w', '--stdin'], { input: text })
}

function bump(state, key) {
  state.n[key] = (state.n[key] ?? 0) + 1
  return state.n[key]
}

function push(state, tries) {
  setFile(state, 'alive.json', json({ run: state.run, at: Date.now(), until: state.until, current: state.current, done: state.done, ended: !!state.ended }))
  const env = { ...ENV, GIT_INDEX_FILE: join(tmpdir(), `ensemble-${state.run}.index`) }
  git(['read-tree', '--empty'], { env })
  const lines = Object.entries(state.files).map(([path, sha]) => `100644 blob ${sha}\t${path}`)
  git(['update-index', '--index-info'], { env, input: lines.join('\n') + '\n' })
  const tree = git(['write-tree'], { env })
  const commit = git(['commit-tree', tree, ...(state.parent ? ['-p', state.parent] : []), '-m', 'ensemble: cloud'])
  retry(() => git(['push', '-q', 'origin', `${commit}:refs/heads/${state.branch}`]), tries)
  state.parent = commit
  state.beat = Date.now()
  save(state)
}

const inboxDir = (state) => `cloud/inbox/${state.run}`

function marks(state) {
  return new Set(list(state, inboxDir(state)))
}

function pending(state) {
  const names = marks(state)
  const ids = [...names].filter((n) => /^[A-Za-z0-9_-]+\.json$/.test(n)).map((n) => n.slice(0, -5))
  const open = ids.filter((id) => !state.done.includes(id) && !names.has(`${id}.cancel`) && !names.has(`${id}.moved`))
  return readMany(state, open.map((id) => `${inboxDir(state)}/${id}.json`))
    .map((text) => (text ? JSON.parse(text) : null))
    .filter(Boolean)
    .sort((a, b) => a.createdAt - b.createdAt)
}

const KIND = { chat: 'Chat-Nachricht', task: 'Aufgabe', routine: 'Routine', probe: 'Test' }

function instructions(state, job) {
  const out = [`═══ Auftrag ${job.id} · ${KIND[job.kind] ?? job.kind}${job.title ? ` „${job.title}“` : ''} ═══`, '']
  if (job.system && job.system !== state.system) {
    state.system = job.system
    save(state)
    out.push('## Systemanweisungen (gelten für diesen ganzen Lauf, bis neue kommen)', job.system, '')
  }
  out.push('## Auftrag', unpack(state, job.prompt), '', '## So meldest du dich')
  out.push(`- Zwischenschritt zeigen: node .ensemble/cloud.mjs progress ${job.id} "kurzer Satz"`)
  out.push(`- Ensemble-Werkzeug: node .ensemble/cloud.mjs tool ${job.id} <name> '<json>'  (Liste: node .ensemble/cloud.mjs tools)`)
  out.push(`- Datei für den Menschen: node .ensemble/cloud.mjs file ${job.id} <pfad>`)
  if (job.kind === 'task') out.push('- Bevor du fertig meldest: Prüf dein Ergebnis Punkt für Punkt gegen das Ziel. Fehlt etwas oder ist etwas falsch, erledige es jetzt.')
  out.push(`- Fertig: Antwort in eine Datei schreiben, dann node .ensemble/cloud.mjs done ${job.id} <datei>`)
  out.push(`- Frage an den Menschen (nur wenn ohne seine Antwort nichts geht): node .ensemble/cloud.mjs ask ${job.id} <datei>`)
  return out.join('\n')
}

function begin(state, job) {
  state.current = job.id
  state.until = null
  push(state)
  process.stdout.write(`${instructions(state, job)}\n`)
}

function keepAlive(state) {
  const info = show(state, `cloud/runs/${state.run}.json`)
  const min = info ? Number(JSON.parse(info).keepAliveMin) : NaN
  return (Number.isFinite(min) && min >= 0 ? min : 10) * 60_000
}

async function wait(state) {
  const deadline = Date.now() + WAIT_MS
  for (;;) {
    fetchBase(state)
    const job = pending(state)[0]
    if (job) return begin(state, job)
    const now = Date.now()
    if (state.until !== null && now >= state.until) {
      state.ended = true
      push(state)
      process.stdout.write('ENDE: Keine weiteren Aufträge. Du bist fertig. Beende die Sitzung jetzt ohne weitere Schritte.\n')
      return
    }
    if (now - state.beat >= BEAT_MS) push(state)
    if (now >= deadline) {
      process.stdout.write('NOCH NICHTS: Ruf node .ensemble/cloud.mjs next gleich noch einmal auf (Bash-Timeout 600000).\n')
      return
    }
    await sleep(POLL_MS)
  }
}

function report(state, id) {
  const names = marks(state)
  if (names.has(`${id}.cancel`) || names.has(`${id}.moved`)) {
    process.stdout.write(`ABBRUCH: Auftrag ${id} wird nicht mehr gebraucht. Hör sofort damit auf, melde nichts mehr dazu und ruf node .ensemble/cloud.mjs next auf.\n`)
    if (!state.done.includes(id)) state.done.push(id)
    if (state.current === id) {
      state.current = null
      state.until = Date.now() + keepAlive(state)
    }
    save(state)
    return 'abort'
  }
  const seen = state.n[`note:${id}`] ?? 0
  const fresh = [...names]
    .map((n) => new RegExp(`^${id}\\.note-(\\d+)\\.json$`).exec(n))
    .filter((m) => m && Number(m[1]) > seen)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b)
  if (!fresh.length) return null
  const texts = readMany(state, fresh.map((n) => `${inboxDir(state)}/${id}.note-${n}.json`))
  for (const text of texts) if (text) process.stdout.write(`Neue Nachricht vom Menschen: ${unpack(state, JSON.parse(text).text)}\n`)
  state.n[`note:${id}`] = fresh.at(-1)
  save(state)
  return 'notes'
}

function settle(state, id, status, text, ok) {
  fetchBase(state)
  const news = report(state, id)
  if (news === 'abort') return
  if (news === 'notes' && status !== 'failed') {
    process.stdout.write(`Noch nicht abgeschlossen: Berücksichtige die neue Nachricht und melde den Auftrag danach erneut mit ${status === 'ask' ? 'ask' : 'done'}.\n`)
    return
  }
  finish(state, id, status, text)
  process.stdout.write(ok)
}

function requireJob(state, id) {
  if (!id || !ID.test(id)) die('Auftragskennung fehlt.')
  if (state.done.includes(id)) die(`Auftrag ${id} ist schon abgeschlossen.`)
}

function toolSpecs(state) {
  const text = show(state, '.ensemble/tools.json') ?? (existsSync('.ensemble/tools.json') ? readFileSync('.ensemble/tools.json', 'utf8') : '[]')
  return JSON.parse(text)
}

function check(spec, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Die Eingabe muss ein JSON-Objekt sein.'
  for (const key of Object.keys(input)) if (!spec.input[key]) return `Unbekanntes Feld ${key}. Erlaubt: ${Object.keys(spec.input).join(', ') || 'keine'}.`
  for (const [key, p] of Object.entries(spec.input)) {
    const value = input[key]
    if (value === undefined) {
      if (!p.optional) return `Feld ${key} fehlt (${p.description}).`
      continue
    }
    if (typeof value !== p.type) return `Feld ${key} muss vom Typ ${p.type} sein.`
    if (p.enum && !p.enum.includes(value)) return `Feld ${key} muss eins von ${p.enum.join(', ')} sein.`
  }
  return null
}

function listTasks(state, input) {
  const paths = list(state, 'state/tasks').map((n) => `state/tasks/${n}`)
  const tasks = readMany(state, paths)
    .map((t) => (t ? JSON.parse(t) : null))
    .filter((t) => t && !t.deletedAt && (!input.status || t.status === input.status))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 40)
    .map((t) => ({ id: t.id, title: t.title, status: t.status, summary: t.summary }))
  return JSON.stringify(tasks)
}

function listRoutines(state) {
  const text = show(state, 'state/routines.json')
  const routines = text ? JSON.parse(text) : []
  return JSON.stringify(routines.filter((r) => !r.deletedAt).map((r) => ({ id: r.id, title: r.title, enabled: r.enabled, schedule: r.schedule, prompt: r.prompt })))
}

async function askPlan(state, name, input) {
  const paths = ['state/series.json', 'state/streak.json', ...['state/plan', 'state/feeds'].flatMap((dir) => list(state, dir).map((n) => `${dir}/${n}`))]
  const texts = readMany(state, paths)
  const { timezone } = JSON.parse(show(state, 'state/settings.json') ?? '{}')
  if (timezone) process.env.TZ = timezone
  const plan = await import('./plan.mjs')
  return plan[name](Object.fromEntries(paths.map((path, n) => [path, texts[n]])), input)
}

function addFile(state, id, path, name) {
  const abs = resolve(path || '')
  if (!path || !existsSync(abs) || !statSync(abs).isFile()) die(`Datei ${path} nicht gefunden.`)
  if (statSync(abs).size > MAX_FILE) die('Die Datei ist größer als 50 MB. Teil sie auf oder pack sie.')
  const clean = (name || basename(abs)).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120)
  state.files[`out/${id}/files/${clean}`] = git(['hash-object', '-w', abs])
  push(state)
  return clean
}

function finish(state, id, status, text) {
  setFile(state, `out/${id}/result.json`, json({ status, text: text.trim(), at: Date.now(), notes: state.n[`note:${id}`] ?? 0 }))
  state.done.push(id)
  if (state.current === id) state.current = null
  state.until = Date.now() + keepAlive(state)
  push(state)
}

const readText = (file) => (file === '-' ? readFileSync(0, 'utf8') : file && existsSync(file) ? readFileSync(file, 'utf8') : die(`Datei ${file} nicht gefunden. Schreib die Antwort zuerst in eine Datei.`))

const commands = {
  async start(payload = '') {
    const run = /lauf=([A-Za-z0-9_-]+)/.exec(payload)?.[1] ?? (ID.test(payload.trim()) ? payload.trim() : null)
    if (!run) die('Lauf-Kennung fehlt. Aufruf: node .ensemble/cloud.mjs start "<Inhalt von routine-fire-payload>"')
    const base = /zweig=([A-Za-z0-9._/-]+)/.exec(payload)?.[1] ?? defaultBranch()
    let state = load(false)
    if (!state || state.run !== run) state = { run, base, branch: `claude/ensemble-${run}`, parent: null, files: {}, n: {}, current: null, done: [], until: null, ended: false, system: null, beat: 0 }
    save(state)
    fetchBase(state)
    if (state.current) {
      const job = JSON.parse(show(state, `${inboxDir(state)}/${state.current}.json`) ?? 'null')
      if (job) return void process.stdout.write(`${instructions({ ...state, system: null }, job)}\n`)
    }
    if (state.until === null) state.until = Date.now() + keepAlive(state)
    const job = pending(state)[0]
    return job ? begin(state, job) : wait(state)
  },
  async next() {
    const state = load()
    if (state.current) die(`Auftrag ${state.current} ist noch offen. Melde ihn zuerst mit done, ask oder fail ab.`)
    if (state.ended) return void process.stdout.write('ENDE: Der Lauf ist beendet. Beende die Sitzung jetzt.\n')
    await wait(state)
  },
  progress(id, ...words) {
    const state = load()
    requireJob(state, id)
    const text = words.join(' ').trim()
    if (text) setFile(state, `progress/${id}/${bump(state, `p:${id}`)}.json`, json({ n: state.n[`p:${id}`], at: Date.now(), text }))
    fetchBase(state)
    push(state)
    process.stdout.write(text ? 'Schritt gemeldet.\n' : 'OK.\n')
    report(state, id)
  },
  beat() {
    try {
      const state = load(false)
      const quiet = Date.now() - (state?.beat ?? 0)
      if (!state?.current || state.ended || quiet < BEAT_MS || quiet > STALE_MS) return
      process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
      push(state, 1)
    } catch {}
  },
  tools() {
    const state = load()
    fetchBase(state)
    for (const spec of toolSpecs(state)) {
      const params = Object.entries(spec.input).map(([k, p]) => `${k}${p.optional ? '?' : ''}: ${p.type}${p.enum ? ` (${p.enum.join('|')})` : ''} – ${p.description}`)
      process.stdout.write(`${spec.name}: ${spec.description}\n${params.map((p) => `  ${p}`).join('\n')}\n`)
    }
  },
  async tool(id, name, raw = '{}') {
    const state = load()
    requireJob(state, id)
    fetchBase(state)
    const spec = toolSpecs(state).find((s) => s.name === name)
    if (!spec) die(`Unbekanntes Werkzeug ${name}. Liste: node .ensemble/cloud.mjs tools`)
    let input
    try {
      input = JSON.parse(raw)
    } catch {
      die(`Die Eingabe muss JSON sein, zum Beispiel '{"fact": "…"}'.`)
    }
    const problem = check(spec, input)
    if (problem) die(problem)
    if (name === 'list_tasks') return void process.stdout.write(`${listTasks(state, input)}\n`)
    if (name === 'list_routines') return void process.stdout.write(`${listRoutines(state)}\n`)
    if (name === 'add_output') return void process.stdout.write(`Datei ${addFile(state, id, input.path, input.name)} abgegeben.\n`)
    if (name === 'ask_user') return settle(state, id, 'ask', input.question, 'Frage gestellt. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).\n')
    if (name === 'list_plan' || name === 'change_plan') {
      const { text, queue } = await askPlan(state, name, input)
      process.stdout.write(`${text}\n`)
      if (!queue) return
    }
    const n = bump(state, `t:${id}`)
    setFile(state, `out/${id}/tools/${n}.json`, json({ n, at: Date.now(), name, input }))
    push(state)
    process.stdout.write(`Vorgemerkt: ${name} wird auf einem Gerät von Ensemble ausgeführt.\n`)
    report(state, id)
  },
  file(id, path, name) {
    const state = load()
    requireJob(state, id)
    process.stdout.write(`Datei ${addFile(state, id, path, name)} abgegeben.\n`)
  },
  done(id, file) {
    const state = load()
    requireJob(state, id)
    settle(state, id, 'done', readText(file), 'Gespeichert. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000), um auf den nächsten Auftrag zu warten.\n')
  },
  ask(id, file) {
    const state = load()
    requireJob(state, id)
    settle(state, id, 'ask', readText(file), 'Frage gestellt. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).\n')
  },
  fail(id, file) {
    const state = load()
    requireJob(state, id)
    settle(state, id, 'failed', readText(file), 'Gemeldet. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).\n')
  },
}

const [command, ...args] = process.argv.slice(2)
if (!commands[command]) die(`Unbekannter Befehl ${command ?? ''}. Befehle: ${Object.keys(commands).join(', ')}.`)
try {
  await commands[command](...args)
} catch (e) {
  die(e instanceof Error ? e.message : String(e))
}
