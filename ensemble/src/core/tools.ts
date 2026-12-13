import type { OutputKind, Routine, Schedule, TaskStatus, ToolCall, ToolSpec } from './types'
import { addOutput, appendMessage, createTask, patchTask, setMemoryDoc, upsertRoutine } from './actions'
import { remember, topicPath, TOPICS, type Topic } from './memory'
import { ALL_DAYS, nextRun } from './schedule'
import { store } from './store'
import { uid } from './ids'

const OUTPUT_KINDS: OutputKind[] = ['document', 'sheet', 'deck', 'site', 'code', 'image', 'other']

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'create_task',
    description: 'Legt eine Aufgabe an, die selbstständig im Hintergrund bearbeitet wird. Für alles, was länger als ein paar Minuten dauert.',
    input: {
      title: { type: 'string', description: 'Kurzer Titel, höchstens sechs Wörter' },
      goal: { type: 'string', description: 'Was am Ende erreicht sein soll, mit allen nötigen Details' },
      start: { type: 'boolean', description: 'Sofort starten (Standard) oder nur speichern', optional: true },
    },
  },
  {
    name: 'list_tasks',
    description: 'Listet Aufgaben mit Status. Optional nach Status filtern.',
    input: {
      status: { type: 'string', description: 'Filter', enum: ['queued', 'running', 'needs-you', 'waiting', 'done', 'failed', 'saved'], optional: true },
    },
  },
  {
    name: 'ask_user',
    description: 'Markiert die laufende Aufgabe als „braucht dich“ und stellt dem Menschen eine Frage. Beende danach deinen Zug.',
    input: { question: { type: 'string', description: 'Die Frage, kurz und konkret' } },
  },
  {
    name: 'create_routine',
    description: 'Legt eine wiederkehrende oder einmalige geplante Aufgabe an.',
    input: {
      title: { type: 'string', description: 'Name der Routine' },
      prompt: { type: 'string', description: 'Was jedes Mal zu tun ist' },
      schedule: { type: 'string', description: 'Art des Zeitplans', enum: ['daily', 'interval', 'once'] },
      time: { type: 'string', description: 'Uhrzeit HH:MM für daily', optional: true },
      days: { type: 'string', description: 'Wochentage als Zahlen 0–6 (0 = Sonntag), kommagetrennt; leer = jeden Tag', optional: true },
      every_hours: { type: 'number', description: 'Abstand in Stunden für interval', optional: true },
      from: { type: 'string', description: 'Beginn HH:MM für interval', optional: true },
      to: { type: 'string', description: 'Ende HH:MM für interval', optional: true },
      at: { type: 'string', description: 'Zeitpunkt ISO 8601 für once', optional: true },
      run_on: { type: 'string', description: 'cloud (läuft auch bei ausgeschaltetem PC) oder pc', enum: ['cloud', 'pc'], optional: true },
    },
  },
  {
    name: 'list_routines',
    description: 'Listet alle Routinen mit Zeitplan und nächstem Lauf.',
    input: {},
  },
  {
    name: 'update_routine',
    description: 'Ändert oder pausiert eine Routine.',
    input: {
      id: { type: 'string', description: 'ID aus list_routines' },
      enabled: { type: 'boolean', description: 'An oder aus', optional: true },
      title: { type: 'string', description: 'Neuer Name', optional: true },
      prompt: { type: 'string', description: 'Neue Anweisung', optional: true },
    },
  },
  {
    name: 'remember',
    description: 'Speichert eine dauerhafte Erinnerung über den Menschen im gemeinsamen Gedächtnis aller Geräte und Konten.',
    input: {
      fact: { type: 'string', description: 'Die Erinnerung als kurzer Satz' },
      topic: { type: 'string', description: 'Thema', enum: [...TOPICS] },
    },
  },
  {
    name: 'notify',
    description: 'Schickt eine Benachrichtigung aufs Gerät. Nur für Dinge, die nicht warten können.',
    input: {
      title: { type: 'string', description: 'Titel' },
      body: { type: 'string', description: 'Ein Satz' },
    },
  },
  {
    name: 'add_output',
    description: 'Meldet eine fertige Datei, damit sie unter „Erstellen“ erscheint.',
    input: {
      name: { type: 'string', description: 'Anzeigename' },
      path: { type: 'string', description: 'Absoluter Pfad der Datei' },
      kind: { type: 'string', description: 'Art', enum: OUTPUT_KINDS },
    },
  },
]

export interface ToolDeps {
  startTask(id: string): void
  notify(title: string, body: string): void
  asked(question: string): void
  device: string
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

export async function handleTool(call: ToolCall, deps: ToolDeps): Promise<string> {
  const i = call.input
  const s = store.get()
  switch (call.name) {
    case 'create_task': {
      const task = createTask({ title: str(i.title) || 'Aufgabe', goal: str(i.goal) || str(i.title), threadId: call.threadId, status: i.start === false ? 'saved' : 'queued' })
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
        runOn: i.run_on === 'pc' ? 'pc' : s.cloud ? 'cloud' : 'pc',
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
    case 'remember': {
      const topic = (TOPICS as readonly string[]).includes(str(i.topic)) ? (str(i.topic) as Topic) : 'notizen'
      const next = remember(s.memory, str(i.fact), topic, Date.now())
      if (next) setMemoryDoc(topicPath(topic), next)
      return next ? 'Gemerkt.' : 'War schon bekannt.'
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
