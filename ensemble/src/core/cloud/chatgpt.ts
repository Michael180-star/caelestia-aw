import type { PullComment } from '../github/api'
import { planText } from '../plan/text'
import type { PlanState } from '../plan/view'
import { TOOL_SPECS } from '../toolSpecs'
import type { Routine, Settings, Task, TaskStatus, ToolSpec } from '../types'
import type { CloudJob, RunAlive, RunResult, RunTool } from './protocol'

export interface Order {
  title: string
  body: string
  path: string
  file: string
}

type GptTool = Pick<RunTool, 'name' | 'input'>

export interface GptAnswer {
  status: RunResult['status']
  text: string
  tools: GptTool[]
  files: { name: string; content: string }[]
  at: number
}

export interface GptState extends PlanState {
  tasks: Record<string, Task>
  routines: Record<string, Routine>
}

export const RUN = 'gpt-'
export const GPT_PREFIX = 'ensemble/chatgpt-'
export const HELPER_PREFIX = 'claude/gpt-'
export const UNREADABLE = 'unreadable'
const BODY_MAX = 60_000
const TITLE_MAX = 120
const TITLE = 'Ensemble:'
const PLAN_DAYS = 14
const LIST_MAX = 20
const PLAIN_MS = 3 * 60_000
const NEEDS_TALK = new Set(['list_tasks', 'list_routines', 'list_plan', 'learn_guide', 'list_learning', 'ask_user', 'add_output'])

export const isGpt = (run: string) => run.startsWith(RUN)
export const gptBranch = (run: string) => `${GPT_PREFIX}${run}`
export const helperBranch = (id: string) => `${HELPER_PREFIX}${id}`

const field = ([key, p]: [string, ToolSpec['input'][string]]) => `${key}${p.optional ? '?' : ''} (${p.description}${p.enum ? `: ${p.enum.join(', ')}` : ''})`
const toolLine = (spec: ToolSpec) => `- ${spec.name}: ${spec.description} Felder: ${Object.entries(spec.input).map(field).join('; ')}`

interface Reader {
  who: string
  ask: string
  text: string
}

const HUMAN: Reader = {
  who: 'Er kommt aus Ensemble, der App deines Menschen. Erledige ihn selbstständig. Der Mensch liest nur deine Kommentare an diesem Pull Request, nicht deinen Chat.',
  ask: 'die nur der Mensch hat',
  text: 'deine Antwort an den Menschen, in Markdown und ohne ein Wort über Pull Requests oder Kommentare',
}

const CLAUDE: Reader = {
  who: 'Er kommt von Claude. Ihr beide arbeitet in Ensemble zusammen, der App eures Menschen: Claude hat gerade eine größere Aufgabe und gibt dir diesen Teil davon. Erledige ihn selbstständig. Claude liest nur deine Kommentare an diesem Pull Request, nicht deinen Chat, und arbeitet mit deiner Antwort weiter.',
  ask: 'die im Auftrag fehlt und die du nicht selbst herausfinden kannst',
  text: 'dein Ergebnis für Claude, in Markdown: vollständig und mit Links zu deinen Quellen',
}

function rules(id: string, check: boolean, reader: Reader): string {
  return [
    '# Auftrag an ChatGPT',
    '',
    `Dieser Pull Request ist ein Auftrag an dich. ${reader.who} Diese Kommentare sind erlaubt und gewollt.`,
    '',
    '## So antwortest du',
    '',
    '1. Ist dieser Pull Request schon geschlossen oder steht schon ein Kommentar mit ENSEMBLE-ANTWORT darin, tu nichts und hör auf.',
    `2. Schreib als Erstes einen Kommentar, der nur aus dieser Zeile besteht: \`ENSEMBLE-START ${id}\``,
    `3. Erledige den Auftrag, der unten steht.${check ? ' Vergleich dein Ergebnis danach Punkt für Punkt mit dem Ziel und bessere nach, bevor du antwortest.' : ''}`,
    `4. Schreib dann genau einen weiteren Kommentar. Seine erste Zeile ist: \`ENSEMBLE-ANTWORT ${id} FERTIG\``,
    `   Nimm FRAGE statt FERTIG, wenn du eine Entscheidung oder Angabe brauchst, ${reader.ask}. Nimm FEHLER, wenn es nicht geht, und sag kurz, warum.`,
    `   Ab der zweiten Zeile steht ${reader.text}.`,
    '',
    'Merge nichts, schließe nichts und ändere sonst nichts in diesem Repository.',
  ].join('\n')
}

const CHANGES = [
  '## Änderungen in Ensemble',
  '',
  'Soll sich in Ensemble etwas ändern (Plan, Aufgaben, Routinen, Gedächtnis, Einstellungen), häng an deinen Antwort-Kommentar einen Block mit einer JSON-Liste an. Ensemble führt sie der Reihe nach aus, sobald deine Antwort da ist:',
  '',
  '```ensemble-tools',
  '[{"name": "remember", "input": {"fact": "Trinkt am liebsten Tee", "topic": "vorlieben"}}]',
  '```',
  '',
  'Das sind die Werkzeuge. Ein Fragezeichen heißt: Das Feld darf fehlen.',
  '',
  ...TOOL_SPECS.filter((spec) => !NEEDS_TALK.has(spec.name)).map(toolLine),
].join('\n')

const FILES = [
  '## Dateien',
  '',
  'Dateien aus dem Auftrag stehen als Pfad in spitzen Klammern, zum Beispiel <uploads/f1/Foto.jpg>. Sie liegen in diesem Repository auf dem Hauptzweig.',
  '',
  'Textdateien (Markdown, CSV, HTML, Code) hängst du an deinen Antwort-Kommentar an, jede als eigener Block mit ihrem Namen. Vier Backticks, damit Codeblöcke in der Datei nicht stören:',
  '',
  '````ensemble-datei bericht.md',
  'Inhalt der Datei',
  '````',
  '',
  'Ist eine Datei kein Text oder zu groß für einen Kommentar, leg sie vor deiner Antwort auf dem Zweig dieses Pull Requests unter `antwort/` ab. Geht das nicht, sag es in deiner Antwort.',
].join('\n')

function write(o: { rules: string; parts: string[]; title: string; prompt: string; path: string; branch: string }): Order {
  const full = [o.rules, ...o.parts, `## Dein Auftrag\n\n${o.prompt}`].filter(Boolean).join('\n\n')
  const fits = full.length <= BODY_MAX
  const title = `${TITLE} ${o.title.replace(/\s+/g, ' ').trim()}`
  return {
    title: title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title,
    body: fits ? full : `${o.rules}\n\n## Dein Auftrag\n\nEr ist zu lang für diese Beschreibung und steht in der Datei \`${o.path}\` auf dem Zweig \`${o.branch}\`. Lies sie ganz, bevor du anfängst.`,
    path: o.path,
    file: `${fits ? 'Der Auftrag steht in der Beschreibung des Pull Requests.' : full}\n`,
  }
}

export function order(run: string, job: Pick<CloudJob, 'id' | 'kind' | 'title' | 'prompt' | 'system'>, state = ''): Order {
  const parts = job.kind === 'probe' ? [] : [CHANGES, FILES, job.system && `## Wer du bist und für wen du arbeitest\n\n${job.system}`, state && `## Stand in Ensemble, als dieser Auftrag abging\n\n${state}`]
  return write({ rules: rules(job.id, job.kind === 'task', HUMAN), parts, title: job.title.trim() || (job.kind === 'chat' ? 'Nachricht aus dem Chat' : 'Auftrag'), prompt: job.prompt, path: `auftraege/${run}.md`, branch: gptBranch(run) })
}

export function helperOrder(o: { id: string; title: string; prompt: string; language: Settings['language'] }): Order {
  const limits = [
    '## Was immer gilt',
    '',
    `- Antworte auf ${o.language === 'en' ? 'Englisch' : 'Deutsch'}.`,
    '- Schreib niemandem im Namen des Menschen, kaufe nichts und schließe nichts ab.',
    '- Passwörter, Ausweis- und Kontonummern gibst du nie weiter.',
  ].join('\n')
  return write({ rules: rules(o.id, true, CLAUDE), parts: [FILES, limits], title: o.title, prompt: o.prompt, path: `auftraege/${o.id}.md`, branch: helperBranch(o.id) })
}

export const setupMessage = (repo: string) =>
  [
    `Erstelle eine Aufgabe, die durch ein GitHub-Ereignis startet: jedes Mal, wenn in meinem Repository ${repo} ein Pull Request geöffnet wird, dessen Titel mit „${TITLE}“ beginnt. Kein Zeitplan. Reagiere nur auf das Öffnen, nicht auf Kommentare, Commits oder geschlossene Pull Requests.`,
    'Name der Aufgabe: Ensemble',
    'Anweisung für jeden Lauf: „Du bist der Cloud-Arbeiter von Ensemble. Lies die Beschreibung des neuen Pull Requests: Sie enthält den ganzen Auftrag und sagt, wie du antwortest. Erledige ihn selbstständig, ohne Rückfragen im Chat, und schreib dein Ergebnis als Kommentar an diesen Pull Request. Wurden mehrere Pull Requests geöffnet, erledige jeden einzeln. Merge nichts, schließe nichts und ändere sonst nichts im Repository.“',
  ].join('\n\n')

const STATUS: Partial<Record<TaskStatus, string>> = { queued: 'startet gleich', running: 'läuft', 'needs-you': 'braucht den Menschen', waiting: 'wartet auf ein Limit', saved: 'gespeichert, nicht gestartet' }

export function stateText(s: GptState, now: number, learning: string[] = [], days = PLAN_DAYS): string {
  const tasks = Object.values(s.tasks).filter((t) => !t.deletedAt && STATUS[t.status]).sort((a, b) => b.updatedAt - a.updatedAt)
  const routines = Object.values(s.routines).filter((r) => !r.deletedAt)
  const section = (title: string, lines: string[]) => (lines.length ? `\n\n${title}:\n${lines.slice(0, LIST_MAX).join('\n')}` : '')
  return `${planText(s, now, { days }, learning)}${section('Offene Aufgaben', tasks.map((t) => `- [${t.id}] ${t.title} (${STATUS[t.status]})`))}${section(
    'Routinen',
    routines.map((r) => `- [${r.id}] ${r.title}${r.enabled ? '' : ' (pausiert)'}: ${JSON.stringify(r.schedule)}`),
  )}`
}

const ANSWER = /^\W*ENSEMBLE-ANTWORT\W*(?:([\w-]+)\W+)?(FERTIG|FRAGE|FEHLER)\b[*`_"“)]*[\s:.–-]*(.*)$/i
const START = /ENSEMBLE-START[^\w\n]*([\w-]+)?/i
const FENCE = /^\s*(`{3,}|~{3,})\s*(.*?)\s*$/
const RESULT: Record<string, RunResult['status']> = { FERTIG: 'done', FRAGE: 'ask', FEHLER: 'failed' }

const bare = (line: string | undefined) => !!line && /^\s*(`{3,}|~{3,})\s*$/.test(line)
const closes = (line: string, fence: string) => bare(line) && line.trim().startsWith(fence)

function fenced(lines: string[]): boolean {
  let open: string | null = null
  for (const line of lines) {
    if (open !== null) open = closes(line, open) ? null : open
    else open = FENCE.exec(line)?.[1] ?? null
  }
  return open !== null
}

function unwrap(before: string[], after: string[]): string[] {
  if (!fenced(before)) return after
  const next = after.findIndex((line) => line.trim())
  const last = after.findLastIndex((line) => line.trim())
  const at = bare(after[next]) ? next : bare(after[last]) ? last : -1
  return after.filter((_, i) => i !== at)
}

const asText = (v: unknown) => (typeof v !== 'object' ? String(v) : Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(',') : JSON.stringify(v))

function readTool(call: { name?: unknown; input?: unknown } | null): GptTool {
  if (typeof call?.name !== 'string') return { name: UNREADABLE, input: {} }
  const spec = TOOL_SPECS.find((s) => s.name === call.name)
  const input = call.input && typeof call.input === 'object' ? Object.entries(call.input) : []
  return { name: call.name, input: Object.fromEntries(input.map(([key, v]) => [key, spec?.input[key]?.type === 'string' && v !== null ? asText(v) : v])) }
}

function readTools(json: string): GptTool[] {
  if (!json.trim()) return []
  let calls: unknown
  try {
    calls = JSON.parse(json)
  } catch {
    return [{ name: UNREADABLE, input: {} }]
  }
  return (Array.isArray(calls) ? calls : [calls]).map(readTool).filter((t) => t.name === 'ask_user' || !NEEDS_TALK.has(t.name))
}

function fileName(raw: string, n: number): string {
  const name = (raw.replace(/["'`]/g, '').split(/[\\/]/).pop() ?? '').replace(/[:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120)
  return /[^.]/.test(name) ? name : `datei-${n}.txt`
}

function withSets(a: GptAnswer): GptAnswer {
  const used = new Set<string>()
  const tools = a.tools.map((t) => {
    const { file, ...input } = t.input
    if (t.name !== 'save_study_set' || typeof file !== 'string' || input.text) return t
    const set = a.files.find((f) => f.name === fileName(file, 0))
    if (!set) return t
    used.add(set.name)
    return { ...t, input: { ...input, text: set.content } }
  })
  return { ...a, tools, files: a.files.filter((f) => !used.has(f.name)) }
}

function content(lines: string[], status: RunResult['status'], at: number): GptAnswer {
  const out: GptAnswer = { status, text: '', tools: [], files: [], at }
  const text: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE.exec(lines[i])
    if (!fence) {
      text.push(lines[i])
      continue
    }
    const close = lines.findIndex((line, n) => n > i && closes(line, fence[1]))
    const end = close === -1 ? lines.length : close
    const block = /^ensemble-(tools|datei)\b[\s:]*(.*)$/i.exec(fence[2])
    const inner = lines.slice(i + 1, end).join('\n')
    if (!block) text.push(...lines.slice(i, end + 1))
    else if (block[1].toLowerCase() === 'tools') out.tools.push(...readTools(inner))
    else out.files.push({ name: fileName(block[2], out.files.length + 1), content: `${inner}\n` })
    i = end
  }
  return { ...withSets(out), text: text.join('\n').trim() }
}

export function readAnswer(comments: PullComment[], job: string, now: number): { started: number | null; answer: GptAnswer | null } {
  let started: number | null = null
  let answer: GptAnswer | null = null
  const plain: PullComment[] = []
  for (const c of comments) {
    const lines = c.body.replace(/\r\n?/g, '\n').split('\n')
    const at = lines.findIndex((line) => ANSWER.test(line))
    const mark = at === -1 ? null : ANSWER.exec(lines[at])!
    const start = START.exec(c.body)
    if (start && (!start[1] || start[1] === job)) started ??= c.at
    if (mark && (!mark[1] || mark[1].toLowerCase() === job.toLowerCase())) answer = content([mark[3], ...unwrap(lines.slice(0, at), lines.slice(at + 1))], RESULT[mark[2].toUpperCase()], c.at)
    else if (!mark && !start && !c.bot && c.body.trim()) plain.push(c)
  }
  const last = plain.at(-1)
  if (!answer && last && now - last.at >= PLAIN_MS) answer = content(plain.map((c) => c.body.replace(/\r\n?/g, '\n')).join('\n\n').split('\n'), 'done', last.at)
  return { started, answer }
}

export function runFiles(run: string, job: string, a: GptAnswer, now: number): { path: string; content: string }[] {
  const alive: RunAlive = { run, at: now, until: null, current: null, done: [job], ended: true }
  const result: RunResult = { status: a.status, text: a.text, at: a.at }
  const json = (path: string, value: object) => ({ path, content: JSON.stringify(value) })
  return [
    json('alive.json', alive),
    json(`out/${job}/result.json`, result),
    ...a.tools.map((t, i) => json(`out/${job}/tools/${i + 1}.json`, { n: i + 1, at: a.at, ...t })),
    ...a.files.map((f) => ({ path: `out/${job}/files/${f.name}`, content: f.content })),
  ]
}
