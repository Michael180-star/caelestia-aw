import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { uploadPath, withFiles } from '../../attachments'
import { account } from '../../testkit'
import { cloudWorld, git, info, job, note, openRun, Session, task } from './testkit'

const PHOTO = { id: 'f1', name: 'Foto 1.jpg' }
const photo = Buffer.from([0xff, 0xd8, 0, 0x0d, 0x0a, 0xff, 0x0a])

const w = cloudWorld({
  'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de' }),
  'state/accounts.json': JSON.stringify({ accounts: [account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: 1 } })], usage: {} }),
  [uploadPath(PHOTO)]: photo,
  '.claude/settings.json': '{ "agent": "ensemble" }',
})

afterAll(() => w.close())

describe('while Claude works', () => {
  it('shows steps, hears the human and never shows its own helpers', async () => {
    const { s } = await openRun(w, 'c1', { j1: task('j1') })
    expect(await s.tool('Bash', { command: 'node .ensemble/cloud.mjs tool list_plan', description: 'Plan holen' })).toBeNull()
    expect(await s.tool('WebSearch', { query: 'Wetter Wien morgen' })).toBeNull()
    expect(await s.tool('Bash', { command: 'python3 a.py', description: 'Rechnet den Mittelwert aus' })).toBeNull()
    expect(await s.tool('Bash', { command: 'python3 a.py', description: 'Rechnet den Mittelwert aus' })).toBeNull()
    expect(await s.tool('Write', { file_path: '/tmp/x/bericht.md', content: 'lang' })).toBeNull()
    expect(s.steps('j1')).toEqual(['Sucht: Wetter Wien morgen', 'Rechnet den Mittelwert aus', 'Schreibt: bericht.md'])
    note(w, 'c1', 'j1', 1, withFiles('Bitte auch übermorgen', [PHOTO]))
    const heard = await s.tool('WebSearch', { query: 'Wetter Wien übermorgen' })
    expect(heard?.hookSpecificOutput).toMatchObject({ hookEventName: 'PostToolUse', additionalContext: expect.stringContaining('Bitte auch übermorgen') })
    expect(heard?.hookSpecificOutput?.additionalContext).toContain('/Foto 1.jpg')
    expect(await s.tool('WebSearch', { query: 'noch etwas' })).toBeNull()
  })

  it('goes back to work when the human writes just before the end, and checks again afterwards', async () => {
    const { s } = await openRun(w, 'c2', { j1: task('j1') })
    await s.stop('Erster Entwurf')
    note(w, 'c2', 'j1', 5, 'Mit Quellen bitte')
    const held = await s.stop('PASST')
    expect(held?.reason).toContain('Mit Quellen bitte')
    expect(w.has('out/j1/result.json', 'c2')).toBe(false)
    expect((await s.stop('Zweiter Entwurf mit Quellen'))?.reason).toContain('PASST')
    await s.stop('PASST.')
    expect(s.result('j1')).toMatchObject({ text: 'Zweiter Entwurf mit Quellen', notes: 5 })
  })

  it('stops a cancelled job at once and goes on with the next one', async () => {
    const { s } = await openRun(w, 'c3', { j1: task('j1'), j2: job('j2') })
    w.deviceWrite({ 'cloud/inbox/c3/j1.cancel': '{}' })
    const told = await s.tool('Read', { file_path: '/x' })
    expect(told).toMatchObject({ decision: 'block', reason: expect.stringContaining('ABGEBROCHEN') })
    const next = await s.stop('ABGEBROCHEN')
    expect(next?.reason).toContain('═══ Auftrag j2')
    expect(w.has('out/j1/result.json', 'c3')).toBe(false)
    w.deviceWrite({ 'cloud/inbox/c3/j2.moved': '{}' })
    expect(await s.stop('Antwort auf etwas, das längst woanders läuft')).toBeNull()
    expect(w.has('out/j2/result.json', 'c3')).toBe(false)
  })

  it('beats in a long job even when nothing new happens', async () => {
    const { s } = await openRun(w, 'c4', { j1: task('j1') }, { ENSEMBLE_STEP_MS: '60000', ENSEMBLE_LOOK_MS: '60000' })
    const before = git(w.origin, 'rev-parse', 'claude/ensemble-c4')
    await s.tool('ToolSearch', { query: 'x' })
    expect(git(w.origin, 'rev-parse', 'claude/ensemble-c4')).toBe(before)
    const slow = new Session(w, 'c4b', { ENSEMBLE_STEP_MS: '60000', ENSEMBLE_LOOK_MS: '60000', ENSEMBLE_BEAT_MS: '1', ENSEMBLE_TMP: s.tmp })
    await slow.hook(['tool'], { tool_name: 'ToolSearch', tool_input: {} })
    expect(git(w.origin, 'rev-parse', 'claude/ensemble-c4')).not.toBe(before)
  })

  it('keeps everything when several tools report at the same time', async () => {
    const { s } = await openRun(w, 'c5', { j1: task('j1') })
    const outs = await Promise.all(Array.from({ length: 6 }, (_, i) => s.cloud('tool', 'remember', JSON.stringify({ fact: `Fakt ${i}`, topic: 'notizen' }))))
    expect(outs.every((o) => o.includes('Vorgemerkt'))).toBe(true)
    const facts = [1, 2, 3, 4, 5, 6].map((n) => (JSON.parse(w.branchFile(`out/j1/tools/${n}.json`, 'c5')) as { input: { fact: string } }).input.fact)
    expect([...facts].sort()).toEqual(['Fakt 0', 'Fakt 1', 'Fakt 2', 'Fakt 3', 'Fakt 4', 'Fakt 5'])
  }, 20_000)

  it('repeats rules and job after the conversation was compacted', async () => {
    const { s } = await openRun(w, 'c6', { j1: task('j1') })
    const text = (await s.parts('compact', { hook_event_name: 'SessionStart', source: 'compact' })).join('\n')
    for (const part of ['SYSTEM-A', 'change_plan', '═══ Auftrag j1', 'Prompt j1', 'Zusammenfassung']) expect(text).toContain(part)
  })

  it('tells the devices when a limit stops it, and takes that back when it goes on', async () => {
    const { s } = await openRun(w, 'c7', { j1: task('j1') })
    await s.hook(['failure'], { hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: "You've hit your 5-hour limit · resets 4:34am (Europe/Vienna)" })
    const { limit, current } = s.alive() as { limit: { text: string; resetsAt: number }; current: string }
    expect(current).toBe('j1')
    expect(limit.text).toContain('5-hour limit')
    expect(new Date(limit.resetsAt).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' })).toBe('04:34')
    expect(limit.resetsAt).toBeGreaterThan(Date.now())
    expect(limit.resetsAt - Date.now()).toBeLessThanOrEqual(86_400_000)
    await s.tool('WebSearch', { query: 'weiter' })
    expect(s.alive().limit ?? null).toBeNull()
  })
})

describe('when something goes wrong', () => {
  it('goes on after a push that did arrive although it looked lost', async () => {
    const { s } = await openRun(w, 'f1', { j1: task('j1') })
    const file = join(s.tmp, 'ensemble-cloud.json')
    const before = readFileSync(file, 'utf8')
    await s.cloud('progress', 'j1', 'Eins')
    writeFileSync(file, before)
    expect(await s.cloud('progress', 'j1', 'Zwei')).toContain('gemeldet')
    expect(s.steps('j1')).toEqual(['Zwei'])
  })

  it('takes over the lock of a command that was killed, and waits for one that still runs', async () => {
    const { s } = await openRun(w, 'f2', { j1: task('j1') })
    const lock = join(s.tmp, 'ensemble-cloud.lock')
    writeFileSync(lock, '4194303')
    expect(await s.cloud('progress', 'Nach dem Absturz')).toContain('gemeldet')
    writeFileSync(lock, String(process.pid))
    const waiting = s.cloud('progress', 'Nach dem Warten')
    await new Promise((r) => setTimeout(r, 400))
    expect(s.steps('j1')).toEqual(['Nach dem Absturz'])
    rmSync(lock)
    expect(await waiting).toContain('gemeldet')
    expect(existsSync(lock)).toBe(false)
  })

  it('ends the run when the session breaks off for another reason', async () => {
    const { s } = await openRun(w, 'f3', { j1: task('j1') })
    await s.hook(['failure'], { hook_event_name: 'StopFailure', error: 'authentication_failed', last_assistant_message: 'Login expired' })
    expect(s.alive()).toMatchObject({ current: 'j1', ended: true })
    expect(await s.stop('Zu spät')).toBeNull()
  })

  it('waits for commands in the background', async () => {
    const { s } = await openRun(w, 'f4', { j1: job('j1') })
    const running = { background_tasks: [{ id: 'b1', type: 'bash', status: 'running', description: 'Rechnet' }] }
    expect((await s.stop('Ich warte auf das Ergebnis.', running))?.reason).toContain('Hintergrund')
    expect(await s.stop('Es sind 42.', running)).toBeNull()
    expect(s.result('j1')).toMatchObject({ text: 'Ich warte auf das Ergebnis.\n\nEs sind 42.' })
  })
})

describe('old commands in a run with hooks', () => {
  it('are noted, and the end of the turn delivers them', async () => {
    const { s } = await openRun(w, 'd1', { j1: task('j1'), j2: task('j2') })
    writeFileSync(join(s.tmp, 'a.md'), 'Antwort aus der Datei')
    const out = await s.cloud('done', 'j1', join(s.tmp, 'a.md'))
    expect(out).toContain('Beende')
    expect(out).not.toContain('next')
    expect((await s.stop('Gemeldet.'))?.reason).toContain('PASST')
    expect((await s.stop('PASST'))?.reason).toContain('═══ Auftrag j2')
    expect(s.result('j1')).toMatchObject({ text: 'Antwort aus der Datei' })
    expect(await s.cloud('tool', 'ask_user', '{"question": "Wien oder Graz?"}')).toContain('Beende')
    await s.stop('Ich warte auf deine Antwort.')
    expect(s.result('j2')).toMatchObject({ status: 'ask', text: 'Wien oder Graz?' })
  })

  it('show the job again when the model starts the old way', async () => {
    const { s } = await openRun(w, 'd2', { j1: job('j1') })
    const again = await s.cloud('start', 'lauf=d2 zweig=main')
    expect(again).toContain('SYSTEM-A')
    expect(again).toContain('Prompt j1')
    expect(again).not.toMatch(/(cloud\.mjs|ensemble) (next|done|start)/)
    expect(await s.cloud('next')).toContain('Auftrag j1 ist noch offen')
  })

  it('work without hooks as before, and a forgotten report is saved at the end', async () => {
    w.deviceWrite({ ...info('d3'), 'cloud/inbox/d3/j1.json': job('j1') })
    const s = new Session(w, 'd3')
    expect(await s.cloud('start', 'lauf=d3 zweig=main')).toContain('cloud.mjs done j1')
    expect(await s.stop('Das hätte ich fast nicht gemeldet.')).toBeNull()
    expect(s.result('j1')).toMatchObject({ text: 'Das hätte ich fast nicht gemeldet.' })
  })
})

describe('ChatGPT as helper in a run with hooks', () => {
  it('is waited for after the answer, without the model', async () => {
    w.deviceWrite({ 'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de', executor: true }) })
    const { s, parts } = await openRun(w, 'e1', { j1: task('j1') }, { ENSEMBLE_FIRST_MS: '1200' })
    expect(parts.join('\n')).toContain('ensemble chatgpt <datei>')
    writeFileSync(join(s.tmp, 'auftrag.md'), 'Sammle Preise.')
    const sent = await s.cloud('chatgpt', join(s.tmp, 'auftrag.md'), 'Preise', 'sammeln')
    expect(sent).toContain('Abgegeben')
    expect(sent).not.toContain('600000')
    const waiting = s.stop('Mein Teil ist fertig.')
    await new Promise((r) => setTimeout(r, 300))
    w.says(1, 'ENSEMBLE-ANTWORT e1-1 FERTIG\nDrei Läden, der billigste hat 499 Euro.')
    const back = await waiting
    expect(back?.reason).toContain('Drei Läden, der billigste hat 499 Euro.')
    expect(w.has('out/j1/result.json', 'e1')).toBe(false)
    expect((await s.stop('Alles zusammen.'))?.reason).toContain('PASST')
    await s.stop('PASST')
    expect(s.result('j1')).toMatchObject({ text: 'Alles zusammen.' })
  })

  it('does not keep the human waiting', async () => {
    const { s } = await openRun(w, 'e2', { j1: task('j1') })
    writeFileSync(join(s.tmp, 'auftrag.md'), 'Sammle Preise.')
    await s.cloud('chatgpt', join(s.tmp, 'auftrag.md'), 'Preise')
    const waiting = s.stop('Mein Teil ist fertig.')
    await new Promise((r) => setTimeout(r, 300))
    note(w, 'e2', 'j1', 3, 'Nur bis 400 Euro')
    expect((await waiting)?.reason).toContain('Nur bis 400 Euro')
    const again = s.stop('Verstanden.')
    await new Promise((r) => setTimeout(r, 300))
    w.deviceWrite({ 'cloud/inbox/e2/j1.cancel': '{}' })
    expect(await again).toBeNull()
    expect(w.github().pulls[1].state).toBe('closed')
    w.deviceWrite({ 'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de' }) })
  })
})

describe('a web page', () => {
  it('comes as text, long ones in pieces, other files as a path', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/blatt.pdf') return void res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.7')
      if (req.url === '/daten.json') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"a": 1}')
      if (req.url === '/weg') return void res.writeHead(404, { 'content-type': 'text/html' }).end('<p>weg</p>')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<title>Öffis</title><main><h1>Fahrplan</h1><p>${'Zug '.repeat(4000)}</p><a href="/a">Mehr</a></main>`)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const s = new Session(w, 'web', { NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' })
    try {
      const first = await s.cloud('web', `${base}/`)
      expect(first).toMatch(/^Öffis\nhttp:/)
      expect(first).toContain('# Fahrplan')
      expect(await s.cloud('web', `${base}/`, /Weiter ab Zeichen (\d+)/.exec(first)![1])).toContain('Mehr')
      expect(await s.cloud('web', `${base}/`, 'links')).toContain(`Mehr: ${base}/a`)
      const pdf = await s.cloud('web', `${base}/blatt.pdf`)
      const path = /(\/\S+\.pdf)/.exec(pdf.replace(`${base}/blatt.pdf`, ''))![1]
      expect(existsSync(path) && readFileSync(path, 'utf8')).toBe('%PDF-1.7')
      expect(await s.cloud('web', `${base}/daten.json`)).toContain('{"a": 1}')
      expect(await s.cloud('web', `${base}/weg`)).toContain('404')
      expect(await s.cloud('web', 'keine-adresse')).toContain('FEHLER')
    } finally {
      server.close()
    }
  })
})
