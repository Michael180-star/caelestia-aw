import { describe, expect, it } from 'vitest'
import type { PullComment, TreeEntry } from '../github/api'
import { item, planState } from '../plan/testkit'
import type { Routine, Task } from '../types'
import { gptBranch, helperOrder, isGpt, order, readAnswer, runFiles, setupMessage, stateText, UNREADABLE } from './chatgpt'
import { parseRunTree } from './protocol'

const T0 = Date.parse('2026-12-28T10:00:00')
const MIN = 60_000
const job = { id: 'j1', kind: 'chat' as const, title: 'Recherche', prompt: 'Finde drei Quellen zu Wien.', system: 'Du bist ChatGPT.' }

let next = 1
const comment = (body: string, over: Partial<PullComment> = {}): PullComment => ({ id: next++, body, bot: false, at: T0, ...over })
const read = (body: string, now = T0) => readAnswer([comment(body)], 'j1', now).answer

describe('order for ChatGPT', () => {
  it('explains how to answer, then gives the system text, the state and the job', () => {
    const { title, body, path, file } = order('gpt-1', job, 'Plan: Zahnarzt')
    expect(title).toBe('Ensemble: Recherche')
    for (const part of ['ENSEMBLE-START j1', 'ENSEMBLE-ANTWORT j1 FERTIG', 'FRAGE', 'FEHLER', '```ensemble-tools', 'ensemble-datei']) expect(body).toContain(part)
    const at = ['ENSEMBLE-START j1', 'Du bist ChatGPT.', 'Plan: Zahnarzt', 'Finde drei Quellen zu Wien.'].map((part) => body.indexOf(part))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(path).toBe('auftraege/gpt-1.md')
    expect(file).toContain('Beschreibung des Pull Requests')
    expect(gptBranch('gpt-1')).toBe('ensemble/chatgpt-gpt-1')
    expect([isGpt('gpt-1'), isGpt('r1')]).toEqual([true, false])
  })

  it('describes only the tools that work without a conversation', () => {
    const { body } = order('gpt-1', job)
    for (const tool of ['create_task', 'create_routine', 'update_routine', 'change_plan', 'save_study_set', 'remember', 'forget', 'update_settings', 'notify']) expect(body).toContain(`- ${tool}: `)
    for (const tool of ['list_tasks', 'list_routines', 'list_plan', 'learn_guide', 'list_learning', 'ask_user', 'add_output']) expect(body).not.toContain(`- ${tool}: `)
    expect(body).toContain('schedule (Art des Zeitplans: daily, interval, once)')
    expect(body).toContain('time? (Uhrzeit HH:MM für daily)')
  })

  it('keeps a test short and free of personal data', () => {
    const { title, body } = order('gpt-1', { ...job, kind: 'probe', title: 'Test', prompt: 'Antworte mit Bereit.', system: 'geheim' }, 'Plan: Zahnarzt')
    expect(title).toBe('Ensemble: Test')
    expect(body).toContain('ENSEMBLE-ANTWORT j1 FERTIG')
    expect(body).toContain('Antworte mit Bereit.')
    for (const part of ['geheim', 'Zahnarzt', 'ensemble-tools']) expect(body).not.toContain(part)
  })

  it('asks for a check against the goal in tasks only', () => {
    expect(order('gpt-1', { ...job, kind: 'task' }).body).toContain('Punkt für Punkt')
    expect(order('gpt-1', job).body).not.toContain('Punkt für Punkt')
  })

  it('moves an order that is too long for a pull request into its file', () => {
    const prompt = 'Lies das. '.repeat(7000)
    const { body, file, path } = order('gpt-1', { ...job, prompt })
    expect(body.length).toBeLessThan(10_000)
    for (const part of ['ENSEMBLE-ANTWORT j1 FERTIG', path, 'ensemble/chatgpt-gpt-1']) expect(body).toContain(part)
    expect(file).toContain(prompt)
  })

  it('keeps titles on one short line', () => {
    const { title } = order('gpt-1', { ...job, title: `Erste Zeile\nzweite ${'lang '.repeat(60)}` })
    expect(title).toMatch(/^Ensemble: Erste Zeile zweite lang/)
    expect(title.length).toBeLessThanOrEqual(120)
    expect(order('gpt-1', { ...job, title: '  ' }).title).toBe('Ensemble: Nachricht aus dem Chat')
    expect(order('gpt-1', { ...job, kind: 'task', title: '' }).title).toBe('Ensemble: Auftrag')
  })
})

describe('order from Claude', () => {
  it('says that Claude reads the answer and leaves changes in Ensemble to Claude', () => {
    const { title, body, path, file } = helperOrder({ id: 'r1-2', title: 'Preise  sammeln', prompt: 'Sammle Preise.', language: 'de' })
    expect(title).toBe('Ensemble: Preise sammeln')
    expect(path).toBe('auftraege/r1-2.md')
    for (const part of ['Claude', 'ENSEMBLE-START r1-2', 'ENSEMBLE-ANTWORT r1-2 FERTIG', 'FRAGE', 'FEHLER', 'Punkt für Punkt', 'ensemble-datei', 'Sammle Preise.', 'auf Deutsch']) expect(body).toContain(part)
    for (const part of ['ensemble-tools', 'change_plan', 'Der Mensch liest']) expect(body).not.toContain(part)
    expect(file).toContain('Beschreibung des Pull Requests')
  })

  it('moves an order that is too long into its file on the branch of Claude', () => {
    const prompt = 'Lies das. '.repeat(7000)
    const { body, file } = helperOrder({ id: 'r1-2', title: 'Lang', prompt, language: 'en' })
    for (const part of ['auftraege/r1-2.md', 'claude/gpt-r1-2', 'ENSEMBLE-ANTWORT r1-2 FERTIG']) expect(body).toContain(part)
    expect(file).toContain(prompt)
    expect(file).toContain('auf Englisch')
  })
})

describe('state for ChatGPT', () => {
  it('lists the plan for two weeks, open tasks and routines', () => {
    const task = (id: string, title: string, status: Task['status'], deletedAt?: number) => ({ id, title, status, updatedAt: T0, deletedAt }) as Task
    const routine = { id: 'r1', title: 'Nachrichten', enabled: false, schedule: { type: 'daily', time: '07:30', days: [1] } } as unknown as Routine
    const text = stateText({ ...planState({ items: [item({ id: 'p1', title: 'Zahnarzt', day: '2027-01-08' })] }), tasks: { a: task('a', 'Referat', 'running'), b: task('b', 'Alt', 'done'), c: task('c', 'Weg', 'saved', T0) }, routines: { r1: routine } }, T0)
    expect(text).toContain('[p1] Zahnarzt')
    expect(text).toContain('- [a] Referat (läuft)')
    expect(text).not.toContain('Alt')
    expect(text).not.toContain('Weg')
    expect(text).toContain('- [r1] Nachrichten (pausiert): {"type":"daily","time":"07:30","days":[1]}')
  })

  it('says how learning is going, where the device knows', () => {
    const state = { ...planState(), tasks: {}, routines: {} }
    expect(stateText(state, T0, ['AC: bereit zu 40 %, 3 fällig, 0 neu'])).toContain('\nLernen:\n- AC: bereit zu 40 %, 3 fällig, 0 neu\n')
    expect(stateText(state, T0)).not.toContain('Lernen')
  })

  it('leaves out what does not exist', () => {
    const text = stateText({ ...planState(), tasks: {}, routines: {} }, T0)
    expect(text).not.toContain('Offene Aufgaben')
    expect(text).not.toContain('Routinen')
  })
})

describe('answer from ChatGPT', () => {
  it('waits for the answer and notices the start', () => {
    expect(readAnswer([], 'j1', T0)).toEqual({ started: null, answer: null })
    expect(readAnswer([comment('ENSEMBLE-START j1', { at: T0 - MIN })], 'j1', T0 + 60 * MIN)).toEqual({ started: T0 - MIN, answer: null })
  })

  it('reads the answer and its state', () => {
    expect(read('ENSEMBLE-ANTWORT j1 FERTIG\nHier sind **drei** Quellen.\n\n- a\n- b')).toEqual({ status: 'done', text: 'Hier sind **drei** Quellen.\n\n- a\n- b', tools: [], files: [], at: T0 })
    expect(read('ENSEMBLE-ANTWORT j1 FRAGE\nWelche Klasse?')).toMatchObject({ status: 'ask', text: 'Welche Klasse?' })
    expect(read('ENSEMBLE-ANTWORT j1 FEHLER\nDie Seite ist weg.')).toMatchObject({ status: 'failed', text: 'Die Seite ist weg.' })
  })

  it.each([
    ['an introduction', 'Hier ist das Ergebnis:\n\nENSEMBLE-ANTWORT j1 FERTIG\nBereit'],
    ['a bold marker', '**ENSEMBLE-ANTWORT j1 FERTIG**\n\nBereit'],
    ['a heading', '# ENSEMBLE-ANTWORT j1 FERTIG\nBereit'],
    ['inline code', '`ENSEMBLE-ANTWORT j1 FERTIG`\nBereit'],
    ['a code block around everything', '```markdown\nENSEMBLE-ANTWORT j1 FERTIG\nBereit\n```'],
    ['a code block around the marker', '```\nENSEMBLE-ANTWORT j1 FERTIG\n```\nBereit'],
    ['quotes around the id', 'ENSEMBLE-ANTWORT `j1` FERTIG\nBereit'],
    ['small letters', 'Ensemble-Antwort j1 fertig\nBereit'],
    ['no id', 'ENSEMBLE-ANTWORT FERTIG\nBereit'],
    ['windows line ends', 'ENSEMBLE-ANTWORT j1 FERTIG\r\n\r\nBereit\r\n'],
    ['the text on the same line', 'ENSEMBLE-ANTWORT j1 FERTIG: Bereit'],
  ])('copes with %s', (_, body) => {
    expect(read(body)).toMatchObject({ status: 'done', text: 'Bereit' })
  })

  it('ignores an answer to another order', () => {
    expect(readAnswer([comment('ENSEMBLE-ANTWORT j2 FERTIG\nFalsch')], 'j1', T0 + 60 * MIN).answer).toBeNull()
  })

  it('takes the last of several answers', () => {
    expect(readAnswer([comment('ENSEMBLE-ANTWORT j1 FERTIG\nAlt'), comment('ENSEMBLE-ANTWORT j1 FERTIG\nNeu')], 'j1', T0).answer?.text).toBe('Neu')
  })

  it('accepts a plain comment only after three quiet minutes, and never one from a bot', () => {
    const plain = [comment('ENSEMBLE-START j1'), comment('Die Hauptstadt ist Wien.', { at: T0 + MIN })]
    expect(readAnswer(plain, 'j1', T0 + 3 * MIN)).toEqual({ started: T0, answer: null })
    expect(readAnswer(plain, 'j1', T0 + 4 * MIN).answer).toEqual({ status: 'done', text: 'Die Hauptstadt ist Wien.', tools: [], files: [], at: T0 + MIN })
    expect(readAnswer([comment('Checks bestanden', { bot: true })], 'j1', T0 + 60 * MIN).answer).toBeNull()
    expect(readAnswer([comment('ENSEMBLE-ANTWORT j1 FERTIG\nBereit', { bot: true })], 'j1', T0).answer?.text).toBe('Bereit')
  })

  it('takes changes out of the text, in order', () => {
    const answer = read(`ENSEMBLE-ANTWORT j1 FERTIG
Ist eingetragen.

\`\`\`ensemble-tools
[
  {"name": "change_plan", "input": {"changes": [{"do": "add", "title": "Gym", "day": "2026-12-29"}]}},
  {"name": "list_plan", "input": {}},
  {"name": "remember", "input": {"fact": "mag Tee"}}
]
\`\`\`
`)
    expect(answer).toMatchObject({ text: 'Ist eingetragen.' })
    expect(answer?.tools).toEqual([
      { name: 'change_plan', input: { changes: '[{"do":"add","title":"Gym","day":"2026-12-29"}]' } },
      { name: 'remember', input: { fact: 'mag Tee' } },
    ])
    expect(read('ENSEMBLE-ANTWORT j1 FERTIG\nOk\n```ensemble-tools\n{"name": "notify", "input": {"title": "a", "body": "b"}}\n```')?.tools).toEqual([{ name: 'notify', input: { title: 'a', body: 'b' } }])
  })

  it('says so when changes cannot be read', () => {
    const tools = (block: string) => read(`ENSEMBLE-ANTWORT j1 FERTIG\nOk\n\`\`\`ensemble-tools\n${block}\n\`\`\``)
    for (const block of ['[{"name": "remember", "input": {"fact": "a" "b"}}]', '["remember"]']) expect(tools(block)).toMatchObject({ text: 'Ok', tools: [{ name: UNREADABLE, input: {} }] })
    for (const block of ['', '[]']) expect(tools(block)).toMatchObject({ text: 'Ok', tools: [] })
  })

  it('turns lists and numbers into the text a tool expects', () => {
    const tools = '[{"name": "create_routine", "input": {"title": "Lauf", "prompt": "x", "schedule": "daily", "time": "07:00", "days": [1, 3], "every_hours": 2}}]'
    expect(read(`ENSEMBLE-ANTWORT j1 FERTIG\nOk\n\`\`\`ensemble-tools\n${tools}\n\`\`\``)?.tools[0].input).toMatchObject({ days: '1,3', every_hours: 2 })
  })

  it('takes files out of the text and keeps their names harmless', () => {
    const answer = read(`ENSEMBLE-ANTWORT j1 FERTIG
Der Bericht liegt bei.

\`\`\`\`ensemble-datei bericht.md
# Bericht

\`\`\`js
let a = 1
\`\`\`
\`\`\`\`

\`\`\`ensemble-datei ../../etc/ho:st.csv
a;b
\`\`\`

\`\`\`ensemble-datei
ohne Namen
\`\`\``)
    expect(answer?.text).toBe('Der Bericht liegt bei.')
    expect(answer?.files).toEqual([
      { name: 'bericht.md', content: '# Bericht\n\n```js\nlet a = 1\n```\n' },
      { name: 'ho_st.csv', content: 'a;b\n' },
      { name: 'datei-3.txt', content: 'ohne Namen\n' },
    ])
  })

  it('puts a study set from a file block into the tool call, so it does not lie around as a file', () => {
    const body = 'ENSEMBLE-ANTWORT j1 FERTIG\nDein Lernset ist da.\n\n````ensemble-datei lernset.md\n# Säuren\nFach: AC\n\n### Karte\nWas?\n```svg\n<svg></svg>\n```\n= Das\n````\n\n```ensemble-tools\n[{"name": "save_study_set", "input": {"file": "./lernset.md", "replace": true}}, {"name": "list_learning", "input": {}}]\n```'
    const answer = read(body)
    expect(answer!.files).toEqual([])
    expect(answer!.tools).toEqual([{ name: 'save_study_set', input: { replace: true, text: '# Säuren\nFach: AC\n\n### Karte\nWas?\n```svg\n<svg></svg>\n```\n= Das\n' } }])
    expect(answer!.text).toBe('Dein Lernset ist da.')
  })

  it('leaves other code blocks alone, even when they show a block of Ensemble', () => {
    const text = 'So geht es:\n\n````md\n```ensemble-tools\n[]\n```\n````\n\n```js\nlet a = 1\n```'
    expect(read(`ENSEMBLE-ANTWORT j1 FERTIG\n${text}`)).toMatchObject({ text, tools: [], files: [] })
  })

  it('reads a file block that was never closed', () => {
    expect(read('ENSEMBLE-ANTWORT j1 FERTIG\nOk\n```ensemble-datei a.txt\nEins\nZwei')).toMatchObject({ text: 'Ok', files: [{ name: 'a.txt', content: 'Eins\nZwei\n' }] })
  })
})

describe('run files', () => {
  it('looks like a finished run of the cloud worker', () => {
    const files = runFiles('gpt-1', 'j1', { status: 'done', text: 'Fertig', tools: [{ name: 'notify', input: {} }, { name: 'remember', input: { fact: 'a' } }], files: [{ name: 'a.md', content: 'A' }], at: T0 }, T0 + MIN)
    const entries: TreeEntry[] = files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', sha: f.path }))
    expect(parseRunTree(entries)).toEqual({
      alive: 'alive.json',
      jobs: { j1: { steps: [], tools: [{ n: 1, sha: 'out/j1/tools/1.json' }, { n: 2, sha: 'out/j1/tools/2.json' }], files: [{ name: 'a.md', sha: 'out/j1/files/a.md', size: 0 }], result: 'out/j1/result.json' } },
    })
    const content = Object.fromEntries(files.map((f) => [f.path, f.path.endsWith('.json') ? JSON.parse(f.content) : f.content]))
    expect(content['alive.json']).toEqual({ run: 'gpt-1', at: T0 + MIN, until: null, current: null, done: ['j1'], ended: true })
    expect(content['out/j1/result.json']).toEqual({ status: 'done', text: 'Fertig', at: T0 })
    expect(content['out/j1/tools/2.json']).toEqual({ n: 2, at: T0, name: 'remember', input: { fact: 'a' } })
    expect(content['out/j1/files/a.md']).toBe('A')
  })
})

describe('setting up ChatGPT', () => {
  it('asks for a task that starts on exactly the pull requests Ensemble and Claude open', () => {
    const text = setupMessage('alex/ensemble-daten')
    expect(text).toContain('Repository alex/ensemble-daten')
    const prefix = /Titel mit „(.+?)“ beginnt/.exec(text)![1]
    expect(order('gpt-1', { id: 'j1', kind: 'chat', title: 'Hallo', prompt: 'Hallo', system: '' }).title.startsWith(prefix)).toBe(true)
    expect(helperOrder({ id: 'h1', title: 'Teil', prompt: 'Mach es', language: 'de' }).title.startsWith(prefix)).toBe(true)
  })
})
