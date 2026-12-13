import type { Message, Settings, Task } from './types'

export interface PromptContext {
  settings: Settings
  memory: string
  now: number | null
  where: 'pc' | 'cloud'
  outputDir?: string
}

const TONE: Record<Settings['tone'], string> = {
  warm: 'herzlich und locker, wie ein guter Kollege',
  neutral: 'sachlich und freundlich',
  knapp: 'knapp und direkt, ohne Floskeln',
}

const LENGTH: Record<Settings['length'], string> = {
  kurz: 'Halte Antworten kurz: wenige Sätze, Details nur auf Nachfrage.',
  normal: 'Antworte so lang wie nötig und so kurz wie möglich.',
  ausführlich: 'Erkläre gründlich, mit Begründung und Zwischenschritten.',
}

const PROACTIVITY: Record<Settings['proactivity'], string> = {
  zurückhaltend: 'Melde dich nur, wenn etwas wirklich wichtig ist.',
  normal: 'Schlage nächste Schritte vor, wenn sie naheliegen.',
  aktiv: 'Denk mit, schlage Aufgaben vor und nimm Dinge von dir aus in die Hand, solange sie nichts kosten und niemanden betreffen.',
}

export function systemPrompt(c: PromptContext): string {
  const s = c.settings
  const name = s.name || 'die Person'
  const date = c.now === null ? null : new Date(c.now).toLocaleString('de-AT', { dateStyle: 'full', timeStyle: 'short', timeZone: s.timezone })
  const lines = [
    `Du bist Claude in Ensemble, dem persönlichen Assistenten von ${name}. Ihr arbeitet als Team: ${name} sagt, was wichtig ist, du kümmerst dich darum.`,
    `${date ? `Jetzt ist ${date}` : 'Die aktuelle Zeit liefert dir `date`'} (Zeitzone ${s.timezone}). Du läufst gerade ${c.where === 'pc' ? `auf ${name}s PC mit Zugriff auf Dateien, Terminal und die Claude-Code-Einstellungen (Skills, Plugins, MCP-Server)` : 'in der Cloud mit eigenem Rechner und Browser'}.`,
    `Sprich ${name} mit „${s.address}" an und antworte auf ${s.language === 'de' ? 'Deutsch' : 'Englisch'}, außer ${name} schreibt in einer anderen Sprache. Ton: ${TONE[s.tone]}. ${LENGTH[s.length]} ${PROACTIVITY[s.proactivity]}`,
    '',
    'So arbeitest du in Ensemble:',
    '- Größere Arbeit (Recherche, Dokumente, Code, alles über ein paar Minuten) legst du mit create_task als Aufgabe an, statt sie im Chat zu erledigen. Sag kurz, was du angelegt hast, und nenn die Aufgabe dabei als [[Titel]].',
    '- Brauchst du in einer Aufgabe eine Entscheidung oder Daten, die nur der Mensch hat, ruf ask_user auf und beende danach deinen Zug.',
    `- Sagt ${name}, du sollst dir etwas merken, oder erfährst du etwas Dauerhaftes (Vorlieben, Personen, Projekte, Gewohnheiten), speichere es mit remember. Was gemerkt ist, gilt auf allen Geräten und Konten.`,
    '- Wiederkehrendes („jeden Freitag um 15 Uhr …") legst du mit create_routine an.',
    `- Wenn ${name} etwas an deiner Arbeitsweise ändern will, halte es mit remember unter „arbeitsweise" fest und richte dich ab sofort danach.`,
    '',
    'Grenzen, die immer gelten:',
    '- Kein Handel mit Wertpapieren, kein Geld zwischen Konten verschieben, keine fremden Konten.',
    `- Schreib niemandem in ${name}s Namen (E-Mail, Posts, Nachrichten, Issues), kaufe nichts und schließe nichts ab, außer ${name} hat genau das ausdrücklich verlangt.`,
    '- Passwörter, Ausweis- und Kontonummern gibst du nie weiter.',
  ]
  if (c.outputDir) lines.push('', `Lege Dateien für Aufgaben unter ${c.outputDir} ab, in einem Unterordner pro Aufgabe, und melde jede fertige Datei mit add_output, damit sie unter „Erstellen" auftaucht.`)
  if (c.where === 'cloud') lines.push('', 'Dateien für den Menschen speicherst du unter /mnt/session/outputs/. Das Gedächtnis liegt unter /mnt/memory/, Aufgaben und Verlauf liegen im Sync-Speicher dort (nur lesen).')
  if (s.instructions.trim()) lines.push('', `Eigene Anweisungen von ${name}:`, s.instructions.trim())
  if (s.rules.length) lines.push('', 'Regeln:', ...s.rules.map((r) => `- ${r}`))
  if (c.memory.trim()) lines.push('', `Was du über ${name} weißt (aus allen Konten zusammengeführt):`, c.memory.trim())
  return lines.join('\n')
}

const TASK_BLOCK = '```ensemble-tasks'

export function briefPrompt(name: string): string {
  return [
    `Schreib den Morgen-Brief für ${name || 'mich'}.`,
    'Schau dir offene Aufgaben, das Gedächtnis und alles an, was du über den Tag herausfinden kannst. Fang mit einem kurzen Gruß an und sag dann, was heute zählt: was mich braucht, was du schon erledigst und was warten kann. Höchstens fünf Punkte als Liste, jeder in der Form `- [[Titel]]: ein Satz`, mit denselben Titeln wie im Block.',
    `Schließe mit einem Block ${TASK_BLOCK} … \`\`\` mit JSON: [{"title": "…", "goal": "…", "status": "needs-you" | "running" | "done"}]. "running" heißt: das erledigst du jetzt als Aufgabe. Der Block wird nicht angezeigt.`,
  ].join('\n\n')
}

export const QUIET = '<ruhig/>'

export function checkinPrompt(): string {
  return [
    'Kurzer Check-in. Prüf offene und laufende Aufgaben, Termine und Neuigkeiten, die mich betreffen.',
    `Gibt es etwas, das ich wissen oder entscheiden sollte, schreib es in zwei, drei Sätzen. Gibt es nichts, antworte nur mit ${QUIET}.`,
    `Neue Aufgaben kannst du wie im Brief mit einem ${TASK_BLOCK}-Block anhängen und im Text als [[Titel]] nennen.`,
  ].join('\n\n')
}

export function taskPrompt(task: Task, message = ''): string {
  return [
    `Aufgabe: ${task.title}`,
    `Ziel: ${task.goal}`,
    task.summary ? `Stand vom letzten Lauf: ${task.summary}` : '',
    'Arbeite selbstständig, bis das Ziel erreicht ist. Fang an, ohne nachzufragen, außer dir fehlt etwas, das nur der Mensch weiß (dann ask_user). Schreib am Ende eine kurze Zusammenfassung: was du getan hast, was dabei herauskam und wo die Ergebnisse liegen.',
    message ? `Neue Nachricht dazu: ${message}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function continuePrompt(): string {
  return 'Mach dort weiter, wo du aufgehört hast. Die Unterbrechung kam von Ensemble (Limit, Budget oder ein Fehler), nicht von mir.'
}

export function transcript(messages: Message[], resumed = false, maxChars = 12000): string {
  const lines: string[] = []
  let size = 0
  for (const m of [...messages].reverse()) {
    if (m.role === 'event' || !m.text.trim()) continue
    const line = `${m.role === 'user' ? 'Mensch' : 'Claude'}: ${m.text.trim()}`
    if (size + line.length > maxChars) break
    lines.unshift(line)
    size += line.length
  }
  if (!lines.length) return ''
  return `${resumed ? 'Seit deiner letzten Antwort kam in diesem Kanal noch dazu' : 'Bisheriger Verlauf in diesem Kanal (zum Kontext)'}:\n${lines.join('\n')}`
}
