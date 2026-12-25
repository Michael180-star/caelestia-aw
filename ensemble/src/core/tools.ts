import type { Attachment, OutputKind, Routine, Schedule, Settings, TaskStatus, ToolCall, ToolSpec } from './types'
import { addOutput, appendMessage, createTask, patchSettings, patchTask, setMemoryDoc, upsertRoutine } from './actions'
import { forget, remember, topicPath, TOPICS, type Topic } from './memory'
import { ALL_DAYS, nextRun } from './schedule'
import { putPlan, putSeries } from './plan/actions'
import { changePlan } from './plan/change'
import { planText } from './plan/text'
import { store } from './store'
import { sharedSetting } from './sync/docs'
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
      run_on: { type: 'string', description: 'auto (Standard: am PC, sonst in der Cloud), pc (nur am PC) oder cloud (immer in der Cloud)', enum: ['auto', 'pc', 'cloud'], optional: true },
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
    name: 'list_plan',
    description: 'Zeigt den Plan des Menschen: Schule, Tests, Termine und Einträge pro Tag, dazu alles ohne Tag, Liegengebliebenes, Wöchentliches und die Streak.',
    input: {
      days: { type: 'number', description: 'Wie viele Tage, 1 bis 28 (Standard 7)', optional: true },
      from: { type: 'string', description: 'Erster Tag als JJJJ-MM-TT (Standard heute)', optional: true },
    },
  },
  {
    name: 'change_plan',
    description: 'Ändert den Plan des Menschen, beliebig viele Änderungen in einem Aufruf. Schule lässt sich nicht ändern.',
    input: {
      changes: {
        type: 'string',
        description: [
          'JSON-Liste. Jede Änderung hat "do": add (title), set (id und neue Werte), done, open oder remove (je id).',
          'Werte: day JJJJ-MM-TT oder null für ohne Tag, part morning, afternoon oder evening, time HH:MM, minutes, note, kind todo oder test, repeat Wochentage wie "1,3" (0 = Sonntag) mit until als letztem Tag.',
          'Neues mit time gilt als fester Termin, außer fixed ist false: für Zeiten, die du selbst gewählt hast. Festes verschiebt oder löscht nur "force": true.',
          'Beispiel: [{"do":"add","title":"Gym","day":"2026-12-29","part":"evening"},{"do":"set","id":"p4k2","day":"2026-12-30"}]',
        ].join(' '),
      },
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
    name: 'forget',
    description: 'Löscht Erinnerungen, die einen Text enthalten, aus dem gemeinsamen Gedächtnis. Für „vergiss …“ oder Überholtes.',
    input: {
      fact: { type: 'string', description: 'Ein Stück Text aus der Erinnerung, mindestens drei Zeichen' },
      topic: { type: 'string', description: 'Nur in diesem Thema suchen', enum: [...TOPICS], optional: true },
    },
  },
  {
    name: 'update_settings',
    description: 'Ändert Aussehen und Verhalten von Ensemble, wenn der Mensch das möchte. Nur angegebene Felder ändern sich.',
    input: {
      theme: { type: 'string', description: 'Design', enum: ['dark', 'light', 'system'], optional: true },
      accent: { type: 'string', description: 'Akzentfarbe als #RRGGBB', optional: true },
      chat_font: { type: 'string', description: 'Schrift im Chat', enum: ['sans', 'serif', 'system', 'custom'], optional: true },
      custom_font: { type: 'string', description: 'Name einer installierten Schrift für chat_font custom', optional: true },
      font_scale: { type: 'number', description: 'Schriftgröße, 0.85 bis 1.3 (1 = normal)', optional: true },
      compact: { type: 'boolean', description: 'Kompakte Darstellung', optional: true },
      motion: { type: 'string', description: 'Animationen', enum: ['full', 'reduced', 'off'], optional: true },
      mascots: { type: 'string', description: 'Wie oft die kleinen Claude-Figuren auftauchen', enum: ['off', 'rare', 'sometimes', 'often'], optional: true },
      tone: { type: 'string', description: 'Ton', enum: ['warm', 'neutral', 'terse'], optional: true },
      length: { type: 'string', description: 'Antwortlänge', enum: ['short', 'normal', 'long'], optional: true },
      proactivity: { type: 'string', description: 'Eigeninitiative', enum: ['reserved', 'normal', 'active'], optional: true },
      address: { type: 'string', description: 'Anrede', enum: ['du', 'sie'], optional: true },
      language: { type: 'string', description: 'Sprache der App und der Antworten', enum: ['de', 'en'], optional: true },
      name: { type: 'string', description: 'Wie der Mensch genannt werden will', optional: true },
      quiet_from: { type: 'string', description: 'Beginn der Ruhezeit HH:MM', optional: true },
      quiet_to: { type: 'string', description: 'Ende der Ruhezeit HH:MM', optional: true },
      study_blocks: { type: 'boolean', description: 'Lernblöcke vor Tests von selbst in den Plan legen', optional: true },
      plan_reminder: { type: 'string', description: 'Uhrzeit HH:MM der Abend-Erinnerung an Offenes im Plan, oder off', optional: true },
      add_rule: { type: 'string', description: 'Neue Regel, ein Satz. Entfernen kann Regeln nur der Mensch.', optional: true },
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
  origin: string
  files?(goal: string): Attachment[]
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
      return planText(s, Date.now(), i)
    case 'change_plan': {
      const { items, series, text } = changePlan(s, str(i.changes), Date.now())
      putSeries(series)
      putPlan(items)
      return text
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
