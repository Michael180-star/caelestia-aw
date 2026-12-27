import type { Attachment, Routine, Schedule, Settings, TaskStatus, ToolCall, ToolSpec } from './types'
import { addOutput, appendMessage, createTask, patchSettings, patchTask, setMemoryDoc, upsertRoutine } from './actions'
import { forget, remember, topicPath, TOPICS, type Topic } from './memory'
import guide from './learn/assets/LERNEN.md?raw'
import { saveSet } from './learn/actions'
import { readSet } from './learn/format'
import { checkedText, guideText, learningText, learnLines, savedText } from './learn/text'
import { ALL_DAYS, nextRun } from './schedule'
import { putPlan, putSeries } from './plan/actions'
import { changePlan } from './plan/change'
import { planText } from './plan/text'
import { store } from './store'
import { sharedSetting } from './sync/docs'
import { OUTPUT_KINDS } from './toolSpecs'
import { uid } from './ids'

export interface ToolDeps {
  startTask(id: string): void
  notify(title: string, body: string): void
  asked(question: string): void
  device: string
  origin: string
  files?(goal: string): Attachment[]
  material?(input: Record<string, unknown>): Promise<string>
  onTaskCreated?(id: string): void
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function hhmm(value: unknown, fallback = ''): string | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(str(value) || fallback)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}

function weekdays(value: unknown): number[] | null {
  if (!str(value)) return ALL_DAYS
  const days = str(value)
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => Number(d) % 7)
  return days.length && days.every((d) => Number.isInteger(d) && d >= 0) ? [...new Set(days)] : null
}

export function parseSchedule(i: Record<string, unknown>): Schedule | null {
  if (i.schedule === 'once') {
    const at = Date.parse(str(i.at))
    return Number.isFinite(at) ? { type: 'once', at } : null
  }
  const days = weekdays(i.days)
  if (!days) return null
  if (i.schedule === 'daily') {
    const time = hhmm(i.time)
    return time ? { type: 'daily', time, days } : null
  }
  const every = Number(i.every_hours)
  const from = hhmm(i.from, '09:00')
  const to = hhmm(i.to, '18:00')
  if (i.schedule !== 'interval' || !(every > 0) || !from || !to) return null
  return { type: 'interval', everyHours: Math.min(12, Math.max(1, Math.round(every))), from, to, days }
}

const CHOICES = {
  theme: ['dark', 'light', 'system'],
  chat_font: ['sans', 'serif', 'system', 'custom'],
  motion: ['full', 'reduced', 'off'],
  mascots: ['off', 'rare', 'sometimes', 'often'],
  tone: ['warm', 'neutral', 'terse'],
  length: ['short', 'normal', 'long'],
  proactivity: ['reserved', 'normal', 'active'],
  address: ['du', 'sie'],
  language: ['de', 'en'],
} as const

const FIELDS: Record<keyof typeof CHOICES, keyof Settings> = {
  theme: 'theme',
  chat_font: 'chatFont',
  motion: 'motion',
  mascots: 'mascots',
  tone: 'tone',
  length: 'length',
  proactivity: 'proactivity',
  address: 'address',
  language: 'language',
}

export function settingsPatch(i: Record<string, unknown>, s: Settings, sameDevice = true): { patch: Partial<Settings>; changed: string[]; errors: string[] } {
  const patch: Record<string, unknown> = {}
  const errors: string[] = []
  for (const [key, allowed] of Object.entries(CHOICES) as [keyof typeof CHOICES, readonly string[]][]) {
    if (i[key] === undefined) continue
    if (allowed.includes(str(i[key]))) patch[FIELDS[key]] = str(i[key])
    else errors.push(`${key} muss eins von ${allowed.join(', ')} sein`)
  }
  if (i.accent !== undefined) {
    if (/^#[0-9a-f]{6}$/i.test(str(i.accent))) patch.accent = str(i.accent).toUpperCase()
    else errors.push('accent muss eine Farbe wie #D97757 sein')
  }
  if (i.custom_font !== undefined) patch.customFont = str(i.custom_font)
  if (i.font_scale !== undefined) {
    const scale = Number(i.font_scale)
    if (Number.isFinite(scale)) patch.fontScale = Math.min(1.3, Math.max(0.85, Math.round(scale * 20) / 20))
    else errors.push('font_scale muss eine Zahl sein')
  }
  if (typeof i.compact === 'boolean') patch.compact = i.compact
  if (i.name !== undefined) patch.name = str(i.name)
  for (const [key, field] of [['quiet_from', 'quietFrom'], ['quiet_to', 'quietTo']] as const) {
    if (i[key] === undefined) continue
    const time = hhmm(i[key])
    if (time) patch[field] = time
    else errors.push(`${key} muss eine Uhrzeit HH:MM sein`)
  }
  if (typeof i.study_blocks === 'boolean') patch.planStudy = i.study_blocks
  if (i.plan_reminder !== undefined) {
    const time = hhmm(i.plan_reminder)
    if (time) patch.planRemindAt = time
    if (time || str(i.plan_reminder) === 'off') patch.notify = { ...s.notify, plan: !!time }
    else errors.push('plan_reminder muss eine Uhrzeit HH:MM oder off sein')
  }
  const rule = str(i.add_rule).replace(/\s+/g, ' ')
  if (rule && !s.rules.some((r) => r.toLowerCase() === rule.toLowerCase())) patch.rules = [...s.rules, rule]
  const differs = Object.keys(patch).filter((key) => JSON.stringify(patch[key]) !== JSON.stringify(s[key as keyof Settings]))
  const away = sameDevice ? [] : differs.filter((key) => !sharedSetting(key))
  if (away.length) errors.push(`${away.join(', ')} gilt nur auf dem Gerät, auf dem es eingestellt wird, und lässt sich dort unter Einstellungen ändern`)
  const changed = differs.filter((key) => !away.includes(key))
  return { patch: Object.fromEntries(changed.map((key) => [key, patch[key]])) as Partial<Settings>, changed, errors }
}

export function refusals(outcome: string): string[] {
  const lines = /^(?:Fehler|Unbekanntes Werkzeug)/.test(outcome) ? [outcome.replace(/^Fehler: /, '')] : (outcome.split(/Nicht (?:geändert|übernommen):\n/)[1]?.split('\n').map((line) => line.replace(/^- /, '')) ?? [])
  return lines.map((line) => line.split(/\.(?:\s|$)/)[0])
}

export async function handleTool(call: ToolCall, deps: ToolDeps): Promise<string> {
  const i = call.input
  const s = store.get()
  switch (call.name) {
    case 'create_task': {
      const goal = str(i.goal) || str(i.title)
      const task = createTask({ title: str(i.title) || 'Aufgabe', goal, threadId: call.threadId, files: deps.files?.(goal), status: i.start === false ? 'saved' : 'queued' })
      deps.onTaskCreated?.(task.id)
      if (i.start !== false) deps.startTask(task.id)
      return `Aufgabe ${task.id} angelegt${i.start === false ? ' und gespeichert' : ' und gestartet'}.`
    }
    case 'list_tasks': {
      const tasks = Object.values(s.tasks)
        .filter((t) => !t.deletedAt && (!i.status || t.status === (i.status as TaskStatus)))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 40)
        .map((t) => ({ id: t.id, title: t.title, status: t.status, summary: t.summary }))
      return JSON.stringify(tasks)
    }
    case 'ask_user': {
      const question = str(i.question)
      if (call.taskId) patchTask(call.taskId, { status: 'needs-you' })
      appendMessage({ threadId: call.threadId, role: 'assistant', kind: 'question', text: question, taskRefs: call.taskId ? [call.taskId] : undefined })
      deps.asked(question)
      return 'Frage gestellt. Beende jetzt deinen Zug; die Antwort kommt als nächste Nachricht.'
    }
    case 'create_routine': {
      const schedule = parseSchedule(i)
      if (!schedule) return 'Fehler: Zeitplan unvollständig. daily braucht time, interval every_hours, once at.'
      const now = Date.now()
      if (schedule.type === 'once' && schedule.at <= now) return 'Fehler: Der Zeitpunkt liegt in der Vergangenheit.'
      const routine: Routine = {
        id: uid('r'),
        title: str(i.title) || 'Routine',
        prompt: str(i.prompt),
        schedule,
        runOn: i.run_on === 'pc' || i.run_on === 'cloud' ? i.run_on : 'auto',
        enabled: true,
        threadId: call.threadId,
        lastRunAt: null,
        createdAt: now,
        updatedAt: now,
      }
      upsertRoutine(routine)
      const next = nextRun(schedule, now)
      return `Routine ${routine.id} angelegt (${routine.runOn}). Nächster Lauf: ${next ? new Date(next).toISOString() : 'keiner'}.`
    }
    case 'list_routines':
      return JSON.stringify(
        Object.values(s.routines)
          .filter((r) => !r.deletedAt)
          .map((r) => ({ id: r.id, title: r.title, enabled: r.enabled, runOn: r.runOn, schedule: r.schedule, prompt: r.prompt })),
      )
    case 'update_routine': {
      const routine = s.routines[str(i.id)]
      if (!routine) return 'Fehler: Routine nicht gefunden.'
      upsertRoutine({
        ...routine,
        enabled: typeof i.enabled === 'boolean' ? i.enabled : routine.enabled,
        title: str(i.title) || routine.title,
        prompt: str(i.prompt) || routine.prompt,
      })
      return 'Routine aktualisiert.'
    }
    case 'list_plan':
      return planText(s, Date.now(), i, learnLines(s, Date.now()))
    case 'change_plan': {
      const { items, series, text } = changePlan(s, str(i.changes), Date.now())
      putSeries(series)
      putPlan(items)
      return text
    }
    case 'learn_guide':
      return guideText(guide, s, s.memory[topicPath('lernen')]?.content ?? '')
    case 'list_learning':
      return learningText(s, Date.now(), i)
    case 'study_material':
      return deps.material?.(i) ?? 'Fehler: Stoff aus Teams holt nur Claude am PC. Leg dafür eine Aufgabe an, die am PC läuft.'
    case 'save_study_set': {
      if (!str(i.text)) return str(i.file) ? `Fehler: Die Datei ${str(i.file)} ist nicht da oder leer.` : 'Fehler: Gib mit file oder text an, was gespeichert werden soll.'
      const { set: draft, problems } = readSet(str(i.text))
      const old = s.sets[str(i.set)]
      if (str(i.set) && (!old || old.deletedAt)) return `Fehler: Das Lernset ${str(i.set)} gibt es nicht. list_learning zeigt alle Kennungen.`
      const { text, ok } = checkedText(draft, problems, !!old)
      if (!ok) return text
      const saved = saveSet(draft, { id: old?.id, replace: i.replace === true })
      return savedText(store.get().subjects[saved.set.subject]?.name ?? draft.subject, saved, problems)
    }
    case 'remember': {
      const topic = (TOPICS as readonly string[]).includes(str(i.topic)) ? (str(i.topic) as Topic) : 'notizen'
      const next = remember(s.memory, str(i.fact), topic, Date.now())
      if (next) setMemoryDoc(topicPath(topic), next)
      return next ? 'Gemerkt.' : 'War schon bekannt.'
    }
    case 'forget': {
      if (str(i.fact).length < 3) return 'Fehler: Gib mindestens drei Zeichen aus der Erinnerung an.'
      const topic = (TOPICS as readonly string[]).includes(str(i.topic)) ? (str(i.topic) as Topic) : undefined
      const { docs, removed } = forget(s.memory, str(i.fact), topic)
      if (!removed.length) return 'Nichts gefunden.'
      if (removed.length > 10) return `Fehler: Das träfe ${removed.length} Erinnerungen. Gib genaueren Text an.`
      for (const [path, content] of Object.entries(docs)) setMemoryDoc(path, content)
      return `Gelöscht: ${removed.join(' | ')}`
    }
    case 'update_settings': {
      const { patch, changed, errors } = settingsPatch(i, s.settings, deps.origin === deps.device)
      if (changed.length) patchSettings(patch)
      const problems = errors.length ? ` Nicht übernommen: ${errors.join('; ')}.` : ''
      return changed.length ? `Geändert: ${changed.join(', ')}.${problems}` : `Nichts geändert.${problems}`
    }
    case 'notify':
      deps.notify(str(i.title) || 'Ensemble', str(i.body))
      return 'Benachrichtigung gesendet.'
    case 'add_output': {
      const path = str(i.path)
      if (!path) return 'Fehler: path fehlt.'
      addOutput({
        name: str(i.name) || path.split(/[\\/]/).pop() || path,
        kind: OUTPUT_KINDS.find((k) => k === str(i.kind)) ?? 'other',
        where: { type: 'local', path, device: deps.device },
        taskId: call.taskId,
      })
      return 'Ergebnis gespeichert.'
    }
    default:
      return `Unbekanntes Werkzeug ${call.name}.`
  }
}

export function jsonSchema(spec: ToolSpec): { type: 'object'; properties: Record<string, unknown>; required: string[] } {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [key, p] of Object.entries(spec.input)) {
    properties[key] = { type: p.type, description: p.description, ...(p.enum ? { enum: p.enum } : {}) }
    if (!p.optional) required.push(key)
  }
  return { type: 'object', properties, required }
}
