import { dayText } from '../plan/text'

interface Test {
  day: string
  title: string
  note?: string
}

interface Build {
  subject: string
  topic: string
  files: string[]
  exam: Test | null
  wish: string
  today: string
}

const STEPS = [
  '1. Lies zuerst learn_guide und halte dich daran.',
  '2. Sieh mit list_learning nach, was es schon gibt.',
  '3. Lies den ganzen Stoff, dann schreib das Lernset.',
  '4. Speichere mit save_study_set und bessere nach, bis nichts mehr zurückkommt.',
]
const DONE = 'Fertig ist die Aufgabe erst, wenn das Lernset gespeichert ist. Schreib danach in zwei, drei Sätzen, was drin ist und was im Stoff fehlte.'
const COPIES = 'Zu Word, PowerPoint und Excel liegt eine Textfassung mit der Endung .md dabei.'

const text = (...parts: (string | false)[]) => parts.filter(Boolean).join('\n\n')

const TITLE = 60

export function buildGoal({ subject, topic, files, exam, wish, today }: Build): string {
  const about = topic.trim()
  const title = !!about && about.length <= TITLE && !about.includes('\n')
  const facts = [
    subject ? `Fach im Lernset: ${subject}` : 'Welches Fach es ist, sagt dir der Stoff. Nimm, wenn es passt, eines aus list_learning.',
    title ? `Titel: ${about}` : [about ? `Thema: ${about}` : 'Das Thema ergibt sich aus dem Stoff.', 'Such einen kurzen Titel aus.'].join('\n'),
    exam && `Test am ${dayText(exam.day, today)}: ${exam.title}${exam.note ? ` (${exam.note.replace(/\s+/g, ' ').trim()})` : ''}`,
    wish.trim() && `Wunsch dazu: ${wish.trim()}`,
  ].filter(Boolean)
  const material = files.length
    ? `Der Stoff: ${files.join(', ')}. ${COPIES}`
    : 'Es gibt keine Unterlagen dazu. Nimm, was in dieser Schulstufe üblich ist, und sag am Ende dazu, dass die Unterlagen der Lehrkraft fehlen.'
  const what = ['Bau ein Lernset', title && `zum Thema „${about}“`, subject ? `im Fach „${subject}“` : !title && 'aus dem Stoff'].filter(Boolean).join(' ')
  return text(`${what}.`, STEPS.join('\n'), facts.join('\n'), material, DONE)
}

export function growGoal({ subject, files, from }: { subject: string; files: string[]; from: string }): string {
  return text(
    `Im Fach „${subject}“ gibt es neuen Stoff${from ? ` aus ${from}` : ''}: ${files.join(', ')}. Mach daraus Aufgaben zum Lernen.`,
    STEPS.join('\n'),
    `Ergänze ein vorhandenes Lernset, wenn der Stoff dazugehört. Ist es ein neues Thema, leg eines an. Fach im Lernset: ${subject}. Steckt nichts zum Lernen darin (Terminliste, Elternbrief), lass es weg und sag das.`,
    COPIES,
    DONE,
  )
}

export function repairGoal({ id, title, reported }: { id: string; title: string; reported: Record<string, string> }): string {
  return text(
    `Im Lernset „${title}“ (Kennung ${id}) hat dein Mensch Aufgaben gemeldet, die nicht stimmen:`,
    Object.entries(reported).map(([task, note]) => `- #${task}: ${note || 'stimmt nicht'}`).join('\n'),
    'Lies learn_guide und hol dir das Lernset mit list_learning und set. Prüf jede gemeldete Aufgabe unabhängig nach. Stimmt sie wirklich nicht, bessere sie aus und lass die Kennung stehen. Stimmt sie doch, mach die Frage oder die Erklärung klarer. Speichere nur die geänderten Aufgaben mit save_study_set und set.',
    'Schreib danach zu jeder in einem Satz, was los war.',
  )
}
