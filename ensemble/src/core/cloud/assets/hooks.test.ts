import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { uploadPath, withFiles } from '../../attachments'
import { cloudWorld, info, job as plain, openRun, Session, task } from './testkit'

const PHOTO = { id: 'f1', name: 'Foto 1.jpg' }
const photo = Buffer.from([0xff, 0xd8, 0, 0x0d, 0x0a, 0xff, 0x0a])
const SYSTEM = `SYSTEM-A\n${Array.from({ length: 90 }, (_, i) => `- Regel ${i}: ${'x'.repeat(60)}`).join('\n')}`
const job: typeof plain = (id, over) => plain(id, { system: SYSTEM, ...over })

const w = cloudWorld({
  'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de' }),
  [uploadPath(PHOTO)]: photo,
  '.claude/settings.json': '{ "agent": "ensemble" }',
})

afterAll(() => w.close())

describe('the job comes with the first message', () => {
  it('says nothing in a session that Ensemble did not start', async () => {
    const s = new Session(w, 'fremd')
    expect(await s.prompt('Was steht in diesem Repository?')).toEqual([])
    expect(await s.stop('Viel.')).toBeNull()
    expect(await s.tool('Bash', { command: 'ls' })).toBeNull()
    expect(readdirSync(s.tmp)).toEqual(['sitzung.jsonl'])
  })

  it('brings rules, tools, time and job in order, each part small enough', async () => {
    const { s, parts } = await openRun(w, 'a1', { j1: job('j1', { prompt: withFiles('Was ist darauf zu sehen?', [PHOTO]), state: 'Heute: Zahnarzt 15:00' }) })
    expect(parts.length).toBeGreaterThan(1)
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(9600)
    const text = parts.join('\n')
    const order = ['nicht nötig, .ensemble/CLOUD.md', 'SYSTEM-A', '- Regel 89', 'change_plan', 'Heute: Zahnarzt 15:00', '═══ Auftrag j1', 'Was ist darauf zu sehen?']
    expect(order.map((x) => text.indexOf(x))).toEqual([...order.map((x) => text.indexOf(x))].sort((a, b) => a - b))
    expect(order.every((x) => text.includes(x))).toBe(true)
    expect(text).toMatch(/Jetzt ist \S+, \d+\. \S+ \d{4}, \d\d:\d\d/)
    expect(text).toContain('VERBINDUNGEN:')
    expect(readFileSync(/^- (\/.*\/Foto 1\.jpg)$/m.exec(text)![1])).toEqual(photo)
    expect(s.alive()).toMatchObject({ current: 'j1', ended: false })
  })

  it('waits for a job that is committed a little later', async () => {
    w.deviceWrite(info('a2'))
    const s = new Session(w, 'a2', { ENSEMBLE_FIRST_MS: '5000' })
    const waiting = s.prompt()
    await new Promise((r) => setTimeout(r, 400))
    w.deviceWrite({ 'cloud/inbox/a2/j1.json': job('j1') })
    expect((await waiting).join('\n')).toContain('Prompt j1')
  })

  it('ends without asking the model when no job comes', async () => {
    w.deviceWrite(info('a3'))
    const s = new Session(w, 'a3', { ENSEMBLE_FIRST_MS: '300' })
    const parts = await s.prompt()
    expect(parts[0]).toMatch(/^block: /)
    expect(parts.slice(1)).toEqual(['null', 'null', 'null'])
    expect(s.alive()).toMatchObject({ current: null, ended: true })
  })

  it('puts what does not fit into a file, without losing a character', async () => {
    const long = Array.from({ length: 1500 }, (_, i) => `Zeile ${i} ${'y'.repeat(40)}`).join('\n')
    const { parts } = await openRun(w, 'a4', { j1: job('j1', { prompt: long }) })
    expect(parts).toHaveLength(4)
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(9600)
    const text = parts.join('\n')
    const path = /(\/\S+\.md)/.exec(text.slice(text.lastIndexOf('Der Rest')))![1]
    const whole = `${text}\n${readFileSync(path, 'utf8')}`
    for (let i = 0; i < 1500; i++) expect(whole).toContain(`Zeile ${i} y`)
  })
})

describe('the plan', () => {
  it('is looked up by the run when the device could not send it along', async () => {
    const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' })
    const item = (id: string, title: string, ahead: number) => ({ id, title, day: day(ahead), part: null, time: null, minutes: null, kind: 'todo', fixed: false, by: 'me', doneAt: null, createdAt: 1, updatedAt: 1 })
    w.deviceWrite({
      'state/plan/2027-01.json': JSON.stringify([item('p1', 'Zahnarzt', 0), item('p2', 'Ausflug', 20)]),
      'state/tasks/t1.json': JSON.stringify({ id: 't1', title: 'Referat', status: 'needs-you', updatedAt: 1 }),
      'state/routines.json': JSON.stringify([{ id: 'brief', title: 'Morgen-Brief', enabled: true, schedule: { type: 'daily', time: '07:00', days: [1] } }]),
    })
    const { s, parts } = await openRun(w, 'd1', { j1: job('j1', { look: true }), j2: job('j2', { look: true }), j3: job('j3'), j4: job('j4', { look: 28 }) })
    const text = parts.join('\n')
    for (const part of ['(heute):\n- [p1] Zahnarzt', '[t1] Referat (braucht den Menschen)', '[brief] Morgen-Brief']) expect(text).toContain(part)
    expect(text).not.toContain('Ausflug')
    expect(text.match(/Jetzt ist/g)).toHaveLength(1)
    const second = await s.stop('Ein ruhiger Tag.')
    expect(second?.reason).toContain('Prompt j2')
    expect(second?.reason).not.toContain('Zahnarzt')
    expect((await s.stop('Immer noch.'))?.reason).not.toContain('Zahnarzt')
    expect((await s.stop('Und jetzt die Woche.'))?.reason).toContain('Ausflug')
  })
})

describe('what the session hears about itself', () => {
  it('is short for a mere test, and complete for the first real job after it', async () => {
    const { s, parts } = await openRun(w, 'g1', { j1: job('j1', { kind: 'probe' }), j2: job('j2') })
    expect(parts).toHaveLength(1)
    expect(parts[0]).toContain('nicht nötig, .ensemble/CLOUD.md')
    expect(parts[0]).not.toContain('change_plan')
    const next = await s.stop('Bereit')
    expect(s.result('j1')).toMatchObject({ text: 'Bereit' })
    for (const part of ['VERBINDUNGEN:', 'SYSTEM-A', 'change_plan', 'Prompt j2']) expect(next?.reason).toContain(part)
  })

  it('depends on the connections it has', async () => {
    const settings = join(w.session, '.claude', 'settings.json')
    const lean = readFileSync(settings, 'utf8')
    writeFileSync(settings, '{ "agent": "ensemble-verbindungen" }')
    const { s, parts } = await openRun(w, 'g2', { j1: job('j1') })
    writeFileSync(settings, lean)
    expect(parts.join('\n')).toContain('ToolSearch')
    expect(parts.join('\n')).not.toContain('VERBINDUNGEN:')
    expect(s.alive()).toMatchObject({ gear: 'links' })
  })
})

describe('the answer is the result', () => {
  it('is saved with what it cost, and the next job follows in the same breath', async () => {
    const { s } = await openRun(w, 'b1', { j1: job('j1') })
    s.say('Ich schaue kurz nach.', { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 9000, output_tokens: 50 }, 2)
    w.deviceWrite({ 'cloud/inbox/b1/j2.json': job('j2', { state: 'Heute frei' }) })
    const next = await s.stop('Es ist ein Foto.')
    expect(s.result('j1')).toMatchObject({ status: 'done', text: 'Ich schaue kurz nach.\n\nEs ist ein Foto.', usage: { input: 15, cacheRead: 1100, cacheWrite: 9200, output: 80, calls: 2 } })
    expect(next?.decision).toBe('block')
    expect(next?.reason).toContain('═══ Auftrag j2')
    expect(next?.reason).toContain('Heute frei')
    expect(next?.reason).not.toContain('SYSTEM-A')
    w.deviceWrite({ 'cloud/inbox/b1/j3.json': job('j3', { state: 'Heute frei', system: 'SYSTEM-B' }) })
    const third = await s.stop('Zweite Antwort.')
    expect(s.result('j2')).toMatchObject({ text: 'Zweite Antwort.', usage: { calls: 1, output: 30 } })
    expect(third?.reason).toContain('SYSTEM-B')
    expect(third?.reason).not.toContain('Heute frei')
    expect(s.alive()).toMatchObject({ current: 'j3', tokens: 1240 })
  })

  it('is waited for without the model, then the run ends', async () => {
    const { s } = await openRun(w, 'b2', { j1: job('j1') })
    expect(await s.stop('Fertig.')).toBeNull()
    expect(s.alive()).toMatchObject({ current: null, ended: true, done: ['j1'] })
    expect(await s.stop('Noch etwas.')).toBeNull()
    expect(w.has('out/j2/result.json', 'b2')).toBe(false)
  })

  it('may be a question, a failure or the wish for connections', async () => {
    const { s } = await openRun(w, 'b3', { j1: job('j1'), j2: job('j2'), j3: job('j3') })
    await s.stop('FRAGE: Welcher Tag passt dir?')
    await s.stop('**FEHLGESCHLAGEN:** Die Seite gibt es nicht mehr.')
    await s.stop('VERBINDUNGEN: Gmail, Notion')
    expect(s.result('j1')).toMatchObject({ status: 'ask', text: 'Welcher Tag passt dir?' })
    expect(s.result('j2')).toMatchObject({ status: 'failed', text: 'Die Seite gibt es nicht mehr.' })
    expect(s.result('j3')).toMatchObject({ status: 'ask', needs: 'Gmail, Notion', text: expect.stringContaining('Gmail, Notion') })
  })

  it('is asked for once more when it is empty', async () => {
    const { s } = await openRun(w, 'b4', { j1: job('j1') })
    expect((await s.stop(''))?.decision).toBe('block')
    expect(w.has('out/j1/result.json', 'b4')).toBe(false)
    expect(await s.stop('')).toBeNull()
    expect(s.result('j1')).toMatchObject({ status: 'failed' })
  })

  it('goes through one final check when it is a task', async () => {
    const { s, parts } = await openRun(w, 'b5', { j1: task('j1'), j2: task('j2') })
    expect(parts.join('\n')).toContain('Aufgabe „Wetter“')
    const check = await s.stop('Ich habe drei Seiten verglichen. Morgen wird es sonnig.')
    expect(check).toMatchObject({ decision: 'block', reason: expect.stringContaining('PASST') })
    expect(w.has('out/j1/result.json', 'b5')).toBe(false)
    const next = await s.stop('PASST')
    expect(s.result('j1')).toMatchObject({ status: 'done', text: 'Ich habe drei Seiten verglichen. Morgen wird es sonnig.', usage: { calls: 2 } })
    expect(s.steps('j1').at(-1)).toContain('Prüft')
    expect(next?.reason).toContain('═══ Auftrag j2')
    await s.stop('Entwurf')
    await s.stop('Verbessert: Es regnet.')
    expect(s.result('j2')).toMatchObject({ text: 'Verbessert: Es regnet.' })
  })

  it('needs no check when the human switched it off', async () => {
    w.deviceWrite({ 'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de', verifyTasks: false }) })
    const { s } = await openRun(w, 'b6', { j1: task('j1') })
    expect(await s.stop('Fertig.')).toBeNull()
    expect(s.result('j1')).toMatchObject({ text: 'Fertig.' })
    w.deviceWrite({ 'state/settings.json': JSON.stringify({ timezone: 'Europe/Vienna', language: 'de' }) })
  })

  it('ends the run in time where Claude Code allows only a few answers in a row', async () => {
    const { s } = await openRun(w, 'b7', Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`j${i}`, job(`j${i}`)])), { CLAUDE_CODE_STOP_HOOK_BLOCK_CAP: '' })
    let answers = 0
    while ((await s.stop(`Antwort ${answers}`)) && answers < 9) answers++
    expect(answers).toBe(6)
    expect(s.result('j6')).toMatchObject({ text: 'Antwort 6' })
    expect(s.alive()).toMatchObject({ ended: true, current: null })
  }, 20_000)
})
