#!/usr/bin/env node
// Ensemble cloud helper. Runs inside a Claude Code session started by an Ensemble routine.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { HERE, HOME, TMP, POLL_MS, BEAT_MS, WAIT_MS, STALE_MS, MAX_FILE, sleep, json, print, die, git, retry, grab, release, locked, load, save, fetchBase, show, settings, readMany, list, unpack, pack, setFile, bump, push, inboxDir, pending, news, head, situation, open, take, keepAlive, end, close, toolSpecs, addStep, github, partner, pushOrder, dropOrders, replyTo, finish } from './run.mjs'
import { brief, hook } from './hooks.mjs'

const ID = /^[A-Za-z0-9_-]+$/

async function instructions(state, job) {
  const out = [head(job), '']
  if (job.system && job.system !== state.system) {
    state.system = job.system
    save(state)
    out.push('## Systemanweisungen (gelten für diesen ganzen Lauf, bis neue kommen)', job.system, '')
  }
  out.push(...situation(state, job, true), '## Auftrag', unpack(state, job.prompt), '', '## So meldest du dich')
  out.push(`- Zwischenschritt zeigen: node .ensemble/cloud.mjs progress ${job.id} "kurzer Satz"`)
  out.push(`- Ensemble-Werkzeug: node .ensemble/cloud.mjs tool ${job.id} <name> '<json>'  (Liste: node .ensemble/cloud.mjs tools)`)
  out.push(`- Datei für den Menschen: node .ensemble/cloud.mjs file ${job.id} <pfad>`)
  if (job.kind === 'task' && (await partner(state))) {
    out.push(`- ChatGPT hilft mit: Größere, klar abgegrenzte Teile gibst du gleich am Anfang ab. Auftrag in eine Datei schreiben, dann node .ensemble/cloud.mjs chatgpt ${job.id} <datei> "kurzer Titel"`)
  }
  if (job.kind === 'task') out.push('- Bevor du fertig meldest: Prüf dein Ergebnis Punkt für Punkt gegen das Ziel. Fehlt etwas oder ist etwas falsch, erledige es jetzt.')
  out.push(`- Fertig: Antwort in eine Datei schreiben, dann node .ensemble/cloud.mjs done ${job.id} <datei>`)
  out.push(`- Frage an den Menschen (nur wenn ohne seine Antwort nichts geht): node .ensemble/cloud.mjs ask ${job.id} <datei>`)
  return out.join('\n')
}

async function begin(state, job) {
  take(state, job)
  push(state)
  print(await instructions(state, job))
  save(state)
}

async function wait() {
  const deadline = Date.now() + WAIT_MS
  const look = async () => {
    const state = load()
    fetchBase(state)
    const job = pending(state)[0]
    if (job) return void (await begin(state, job))
    const now = Date.now()
    if (state.until !== null && now >= state.until) {
      end(state)
      return print('ENDE: Keine weiteren Aufträge. Du bist fertig. Beende die Sitzung jetzt ohne weitere Schritte.')
    }
    if (now - state.beat >= BEAT_MS) push(state)
    if (now >= deadline) return print('NOCH NICHTS: Ruf node .ensemble/cloud.mjs next gleich noch einmal auf (Bash-Timeout 600000).')
    return true
  }
  while (await locked(look)) await sleep(POLL_MS)
}

function report(state, id) {
  const { gone, notes } = news(state, id)
  if (gone) {
    print(`ABBRUCH: Auftrag ${id} wird nicht mehr gebraucht. Hör sofort damit auf ${state.hooks ? 'und antworte nur mit ABGEBROCHEN.' : 'und melde nichts mehr dazu. Ruf node .ensemble/cloud.mjs next auf.'}`)
    if (state.hooks) return 'abort'
    close(state, id)
    dropOrders(state, id)
  }
  for (const note of notes) print(note)
  save(state)
  return gone ? 'abort' : notes.length ? 'notes' : null
}

function settle(state, id, status, text, ok) {
  if (state.hooks) {
    state.settled = { status, text: text.trim() }
    save(state)
    return print('Notiert. Beende jetzt deine Antwort mit einem kurzen Satz, Ensemble liefert das Ergebnis dann aus.')
  }
  fetchBase(state)
  const heard = report(state, id)
  if (heard === 'abort') return
  if (heard === 'notes' && status !== 'failed') return print(`Noch nicht abgeschlossen: Berücksichtige die neue Nachricht und melde den Auftrag danach erneut mit ${status === 'ask' ? 'ask' : 'done'}.`)
  finish(state, id, status, text)
  push(state)
  print(ok)
}

function claim(state, args) {
  const named = args.length && (args[0] === state.current || state.done.includes(args[0]))
  const id = named ? args.shift() : state.current
  if (!id) die('Es gibt gerade keinen offenen Auftrag.')
  if (state.done.includes(id)) die(`Auftrag ${id} ist schon abgeschlossen.`)
  return id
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
  const paths = [
    ...['state/series.json', 'state/streak.json', 'state/learn/subjects.json', 'memory/lernen.md', '.ensemble/LERNEN.md'],
    ...['state/plan', 'state/feeds', 'state/learn/sets', 'state/learn/progress'].flatMap((dir) => list(state, dir).map((n) => `${dir}/${n}`)),
  ]
  const texts = readMany(state, paths)
  const { timezone } = settings(state)
  if (timezone) process.env.TZ = timezone
  const plan = await import('./plan.mjs')
  return plan[name](Object.fromEntries(paths.map((path, n) => [path, texts[n]])), input)
}

function addFile(state, id, path, name) {
  const abs = resolve(HERE, path || '')
  if (!path || !existsSync(abs) || !statSync(abs).isFile()) die(`Datei ${path} nicht gefunden.`)
  if (statSync(abs).size > MAX_FILE) die('Die Datei ist größer als 50 MB. Teil sie auf oder pack sie.')
  const clean = (name || basename(abs)).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120)
  state.files[`out/${id}/files/${clean}`] = git(['hash-object', '-w', abs])
  push(state)
  return clean
}

const OFFLINE = new Set(['list_plan', 'change_plan', 'learn_guide', 'list_learning', 'save_study_set'])
const readText = (file) => (file === '-' ? readFileSync(0, 'utf8') : file && existsSync(resolve(HERE, file)) ? readFileSync(resolve(HERE, file), 'utf8') : die(`Datei ${file} nicht gefunden. Schreib die Antwort zuerst in eine Datei.`))

const over = (args, status, ok) =>
  locked(() => {
    const state = load()
    const id = claim(state, args)
    settle(state, id, status, readText(args[0]), ok)
  })

async function web(address = '', part = '') {
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url || !/^https?:$/.test(url.protocol)) die('Das ist keine Webadresse. Sie beginnt mit https://.')
  const { pageLinks, pageText, piece } = await import('./page.mjs')
  const dir = join(TMP, 'ensemble-web')
  const file = join(dir, createHash('sha256').update(url.href).digest('hex').slice(0, 16))
  mkdirSync(dir, { recursive: true })
  if (!part || !existsSync(`${file}.json`)) {
    const args = ['-sSLg', '--compressed', '--proto', '=http,https', '--max-time', '60', '--max-filesize', String(MAX_FILE), '-A', 'Mozilla/5.0 (compatible; Ensemble)', '-H', 'Accept-Language: de,en;q=0.7']
    const res = spawnSync('curl', [...args, '-o', file, '-w', '%{http_code}\n%{content_type}\n%{url_effective}', url.href], { encoding: 'utf8', timeout: 90_000 })
    if (res.status !== 0) die(`Die Seite ist nicht erreichbar: ${(res.stderr || res.error?.message || '').trim()}`)
    const [code, type, final] = res.stdout.split('\n')
    if (Number(code) >= 400) die(`Die Seite antwortet mit Fehler ${code}.`)
    writeFileSync(`${file}.json`, json({ type: type.toLowerCase(), final }))
  }
  const { type, final } = JSON.parse(readFileSync(`${file}.json`, 'utf8'))
  const raw = existsSync(file) ? readFileSync(file) : Buffer.alloc(0)
  const isPage = !type || /html/.test(type)
  if (!isPage && !/^text\/|json|xml|javascript|csv|yaml/.test(type)) {
    const ending = /^\.[a-z0-9]{1,5}$/i.test(extname(new URL(final).pathname)) ? extname(new URL(final).pathname) : `.${/\/([a-z0-9]+)/.exec(type)?.[1] ?? 'bin'}`
    renameSync(file, `${file}${ending}`)
    rmSync(`${file}.json`)
    return print(`Das ist keine Seite, sondern eine Datei (${type}). Öffne sie mit Read: ${file}${ending}`)
  }
  const named = /charset=["']?([\w-]+)/.exec(type) ?? /charset=["']?([\w-]+)/i.exec(raw.subarray(0, 2048).toString('latin1'))
  let text
  try {
    text = new TextDecoder(named?.[1] ?? 'utf-8').decode(raw)
  } catch {
    text = raw.toString('utf8')
  }
  const from = Number(part) || 0
  if (part === 'links') return print(pageLinks(text, final).map((l) => `${l.text}: ${l.url}`).join('\n') || 'Keine Links gefunden.')
  print(isPage ? pageText(text, final, from) : piece(text, [final], from))
}

const commands = {
  async start(payload = '') {
    const run = /lauf=([A-Za-z0-9_-]+)/.exec(payload)?.[1] ?? (ID.test(payload.trim()) ? payload.trim() : null)
    if (!run) die('Lauf-Kennung fehlt. Aufruf: node .ensemble/cloud.mjs start "<Inhalt von routine-fire-payload>"')
    const started = await locked(async () => {
      const state = open(run, payload)
      fetchBase(state)
      const text = state.current && show(state, `${inboxDir(state)}/${state.current}.json`)
      if (text) {
        print(state.hooks ? await brief(state, JSON.parse(text), 'Hier ist noch einmal alles, was für diesen Lauf gilt:') : await instructions({ ...state, system: null }, JSON.parse(text)))
        return true
      }
      if (state.until === null) state.until = Date.now() + keepAlive(state)
      save(state)
    })
    if (!started) await wait()
  },
  async next() {
    const { current, ended, hooks } = load()
    if (current) die(`Auftrag ${current} ist noch offen. ${hooks ? 'Beende deine Antwort, dann kommt der nächste von selbst.' : 'Melde ihn zuerst mit done, ask oder fail ab.'}`)
    if (ended) return print('ENDE: Der Lauf ist beendet. Beende die Sitzung jetzt.')
    await wait()
  },
  progress: (...args) =>
    locked(() => {
      const state = load()
      const id = claim(state, args)
      const text = args.join(' ').trim()
      if (text) addStep(state, id, text)
      fetchBase(state)
      push(state)
      print(text ? 'Schritt gemeldet.' : 'OK.')
      report(state, id)
    }),
  beat() {
    try {
      const quiet = () => Date.now() - (load(false)?.beat ?? 0)
      if (!load(false)?.current || quiet() < BEAT_MS || quiet() > STALE_MS || !grab(0)) return
      const state = load(false)
      if (state?.current && !state.ended) push(state, 1)
    } catch {}
  },
  tools: (wanted) =>
    locked(() => {
      const state = load()
      fetchBase(state)
      for (const spec of toolSpecs(state).filter((s) => !wanted || s.name === wanted)) {
        const params = Object.entries(spec.input).map(([k, p]) => `${k}${p.optional ? '?' : ''}: ${p.type}${p.enum ? ` (${p.enum.join('|')})` : ''} – ${p.description}`)
        print(`${spec.name}: ${spec.description}\n${params.map((p) => `  ${p}`).join('\n')}`)
      }
    }),
  tool: (...args) =>
    locked(async () => {
      const state = load()
      const id = claim(state, args)
      const [name, raw = '{}'] = args
      fetchBase(state)
      const spec = toolSpecs(state).find((s) => s.name === name)
      if (!spec) die(`Unbekanntes Werkzeug ${name}. Liste: node .ensemble/cloud.mjs tools`)
      let input
      try {
        input = JSON.parse(raw === '-' ? readFileSync(0, 'utf8') : raw)
      } catch {
        die(`Die Eingabe muss JSON sein, zum Beispiel '{"fact": "…"}'.`)
      }
      const problem = check(spec, input)
      if (problem) die(problem)
      if (name === 'list_tasks') return print(listTasks(state, input))
      if (name === 'list_routines') return print(listRoutines(state))
      if (name === 'add_output') return print(`Datei ${addFile(state, id, input.path, input.name)} abgegeben.`)
      if (name === 'ask_user') return settle(state, id, 'ask', input.question, 'Frage gestellt. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).')
      if (name === 'save_study_set' && input.file && !input.text) {
        const { file, ...rest } = input
        const path = resolve(HERE, file)
        if (!existsSync(path) || !statSync(path).isFile()) die(`Datei ${file} nicht gefunden.`)
        input = { ...rest, text: readFileSync(path, 'utf8') }
      }
      if (OFFLINE.has(name)) {
        const { text, queue } = await askPlan(state, name, input)
        print(text)
        if (!queue) return
      }
      const n = bump(state, `t:${id}`)
      setFile(state, `out/${id}/tools/${n}.json`, json({ n, at: Date.now(), name, input }))
      push(state)
      print(`Vorgemerkt: ${name} wird auf einem Gerät von Ensemble ausgeführt.`)
      report(state, id)
    }),
  file: (...args) =>
    locked(() => {
      const state = load()
      const id = claim(state, args)
      print(`Datei ${addFile(state, id, ...args)} abgegeben.`)
    }),
  chatgpt: (...args) =>
    locked(async () => {
      const state = load()
      const id = claim(state, args)
      const [file, ...rest] = args
      const text = pack(state, readText(file).trim())
      fetchBase(state)
      const account = await partner(state)
      if (!account) return print('ChatGPT ist gerade nicht verfügbar. Erledige es selbst.')
      const team = await import('./team.mjs')
      const n = bump(state, 'gpt')
      const key = `${state.run}-${n}`
      const title = rest.join(' ').trim() || text.split('\n')[0].slice(0, 80)
      const branch = team.helperBranch(key)
      const order = team.helperOrder({ id: key, title, prompt: text, language: settings(state).language })
      try {
        pushOrder(state, branch, order)
        const pull = retry(() => github('POST', 'pulls', { title: order.title, body: order.body, head: branch, base: state.base }), 3)
        state.orders = { ...state.orders, [n]: { job: id, key, title, branch, account, pr: pull.number, url: pull.html_url, at: Date.now(), open: true } }
      } catch (e) {
        state.alone = true
        save(state)
        return print(`ChatGPT ist von hier aus nicht erreichbar (${e.message}). Erledige es selbst.`)
      }
      addStep(state, id, `ChatGPT übernimmt: ${title}`)
      push(state)
      print(
        state.hooks
          ? 'Abgegeben an ChatGPT. Arbeite am Rest weiter. Bist du damit fertig, beende deine Nachricht; die Antwort von ChatGPT kommt dann von selbst.'
          : `Abgegeben an ChatGPT. Arbeite am Rest weiter und hol die Antwort danach mit node .ensemble/cloud.mjs antwort ${id} ${n} (Bash-Timeout 600000).`,
      )
      report(state, id)
    }),
  async antwort(...args) {
    const deadline = Date.now() + WAIT_MS
    const look = async () => {
      const state = load()
      const rest = [...args]
      const id = claim(state, rest)
      const [n] = rest
      if (state.orders?.[n]?.job !== id) die(`Zu Auftrag ${id} gibt es keinen Auftrag ${n ?? ''} an ChatGPT.`)
      const again = `node .ensemble/cloud.mjs antwort ${id} ${n}`
      if (!state.orders[n].reply) {
        fetchBase(state)
        const heard = report(state, id)
        if (heard === 'abort') return
        if (heard === 'notes') return print(`ChatGPT arbeitet noch. Berücksichtige die neue Nachricht und hol die Antwort danach mit ${again}.`)
      }
      const reply = await replyTo(state, id, n)
      if (reply) {
        state.orders[n].told = true
        save(state)
        return print(reply)
      }
      const now = Date.now()
      if (now >= deadline) return print(`NOCH NICHTS: ChatGPT arbeitet noch. Mach inzwischen anderes oder ruf ${again} gleich noch einmal auf (Bash-Timeout 600000).`)
      if (now - state.beat >= BEAT_MS) push(state)
      return true
    }
    while (await locked(look)) await sleep(POLL_MS)
  },
  done: (...args) => over(args, 'done', 'Gespeichert. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000), um auf den nächsten Auftrag zu warten.'),
  ask: (...args) => over(args, 'ask', 'Frage gestellt. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).'),
  fail: (...args) => over(args, 'failed', 'Gemeldet. Ruf jetzt node .ensemble/cloud.mjs next auf (Bash-Timeout 600000).'),
  web,
  hook,
}

process.on('exit', release)
process.chdir(HOME)
const [command, ...args] = process.argv.slice(2)
if (!Object.hasOwn(commands, command ?? '')) die(`Unbekannter Befehl ${command ?? ''}. Befehle: ${Object.keys(commands).join(', ')}.`)
try {
  await commands[command](...args)
} catch (e) {
  die(e instanceof Error ? e.message : String(e))
}
