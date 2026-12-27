import { bodyOf } from '../memory'
import { dayText } from '../plan/text'
import { dayKey } from '../time'
import type { Saved } from './actions'
import { printSet } from './format'
import { isWeak, levelOf, scopeOf, setsOf, solidity, subjectLevel, subjectsOf, uncovered, type LearnState } from './progress'
import { recall, type Review } from './recall'
import type { Draft, Exercise, Problem, StudySet, StudySubject } from './types'

const WEAK = 5
const SHAKY = 0.85
const ASK = 90

const tasks = (n: number) => (n === 1 ? '1 Aufgabe' : `${n} Aufgaben`)
const percent = (x: number) => `${Math.round(x * 100)} %`
const nameOf = (x: StudySubject) => (x.long ? `${x.name} (${x.long})` : x.name)
const quote = (t: Exercise) => {
  const text = (t.ask || (t.kind === 'balance' ? t.equation : '')).replace(/\s+/g, ' ')
  return `„${text.length > ASK ? `${text.slice(0, ASK)}…` : text}“`
}

function topics(set: StudySet): string {
  const count = new Map<string, number>()
  for (const t of set.tasks) count.set(t.topic, (count.get(t.topic) ?? 0) + 1)
  return [...count].map(([topic, n]) => `${topic} (${n})`).join(', ')
}

function reportedOf(set: StudySet): [Exercise, string][] {
  return set.tasks.flatMap((t) => (set.reported?.[t.id] !== undefined ? [[t, set.reported[t.id]] as [Exercise, string]] : []))
}

function setLines(s: LearnState, set: StudySet, now: number): string[] {
  const reviews = s.reviews[set.id] ?? {}
  const level = levelOf(s, [set], now, null)
  const shaky = (r: Review | undefined) => !!r && (isWeak(r) || recall(r, now) < SHAKY)
  const weak = set.tasks.filter((t) => shaky(reviews[t.id])).sort((a, b) => solidity(reviews[a.id], now) - solidity(reviews[b.id], now)).slice(0, WEAK)
  const reported = reportedOf(set)
  return [
    `- [${set.id}] ${set.title}: ${tasks(level.total)}, ${level.seen} schon geübt, ${level.due} fällig, bereit zu ${percent(level.ready)}`,
    set.tasks.length ? `  Abschnitte: ${topics(set)}` : '',
    set.sources.length ? `  Quellen: ${set.sources.join('; ')}` : '',
    weak.length ? `  Schwach: ${weak.map(quote).join(', ')}` : '',
    reported.length ? `  Gemeldet: ${reported.map(([t, note]) => `#${t.id} ${quote(t)}${note ? ` (${note})` : ''}`).join(', ')}` : '',
  ].filter(Boolean)
}

function wholeSet(s: LearnState, set: StudySet, now: number): string {
  const reviews = s.reviews[set.id] ?? {}
  const draft: Draft = { subject: s.subjects[set.subject]?.name ?? '', title: set.title, sources: set.sources, sheet: set.sheet, tasks: set.tasks }
  const state = set.tasks.flatMap((t) => {
    const r = reviews[t.id]
    if (!r) return []
    return `- #${t.id}: ${[r.hits ? `sicher zu ${percent(solidity(r, now))}` : 'sitzt noch nicht', r.lapses && `${r.lapses}-mal falsch`].filter(Boolean).join(', ')}`
  })
  const reported = reportedOf(set)
  return [
    `Lernset ${set.id}. Willst du etwas ändern, speichere es mit save_study_set. Die Kennungen mit # bleiben stehen, dann bleibt auch der Lernfortschritt.`,
    `\`\`\`\`lernset\n${printSet(draft).trim()}\n\`\`\`\``,
    reported.length ? `Gemeldet:\n${reported.map(([t, note]) => `- #${t.id}: ${note || 'stimmt nicht'}`).join('\n')}` : '',
    state.length ? `Stand:\n${state.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function learningText(s: LearnState, now: number, input: { set?: unknown }): string {
  const id = typeof input.set === 'string' ? input.set.trim() : ''
  if (id) {
    const set = s.sets[id]
    return set && !set.deletedAt ? wholeSet(s, set, now) : `Fehler: Das Lernset ${id} gibt es nicht. list_learning ohne set zeigt alle Kennungen.`
  }
  const today = dayKey(now)
  const subjects = subjectsOf(s).map((subject) => {
    const scope = scopeOf(s, subject, now)
    const sets = setsOf(s, subject.id)
    const exam = scope.exam ? `, Test am ${dayText(scope.exam.day, today)}${scope.asked.length ? '' : ' (noch ohne Lernset)'}` : ''
    const head = sets.length ? `bereit zu ${percent(subjectLevel(s, scope, now).ready)}` : 'noch kein Lernset'
    const material = subject.folder && `Stoff: Teams-Ordner „${subject.folder.name}“, holen kann ihn Claude am PC mit study_material`
    return [`${nameOf(subject)}${exam}: ${head}`, material, ...sets.flatMap((set) => setLines(s, set, now))].filter(Boolean).join('\n')
  })
  const open = uncovered(s, now)
  return [
    subjects.length ? 'In eckigen Klammern steht die Kennung eines Lernsets.' : 'Noch keine Lernsets.',
    ...subjects,
    open.length ? `Tests ohne Lernset:\n${open.map((e) => `- ${dayText(e.day, today)}: ${e.title}${e.note ? ` (${e.note.replace(/\s+/g, ' ').slice(0, ASK)})` : ''}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function learnLines(s: LearnState, now: number): string[] {
  const today = dayKey(now)
  return subjectsOf(s).flatMap((subject) => {
    const scope = scopeOf(s, subject, now)
    if (!scope.all.length) return []
    const level = subjectLevel(s, scope, now)
    return `${subject.name}: ${[`bereit zu ${percent(level.ready)}`, `${level.due} fällig`, `${level.fresh} neu`, scope.exam && `Test am ${dayText(scope.exam.day, today)}`].filter(Boolean).join(', ')}`
  })
}

export function guideText(guide: string, s: LearnState, wishes: string): string {
  const own = bodyOf(wishes)
  const subjects = subjectsOf(s).map(nameOf)
  return [guide.trim(), own && `## Eigene Wünsche deines Menschen (gehen vor)\n\n${own}`, subjects.length ? `Fächer in Ensemble: ${subjects.join(', ')}` : ''].filter(Boolean).join('\n\n')
}

const problemLine = (p: Problem) => `- ${p.n === null ? '' : `Aufgabe ${p.n} (${p.kind}, Zeile ${p.line}): `}${p.text}`

function problemsText(problems: Problem[]): string {
  return `Bessere nur diese aus und speichere noch einmal.\nNicht übernommen:\n${problems.map(problemLine).join('\n')}`
}

export function checkedText(draft: Draft, problems: Problem[], changing: boolean): { text: string; ok: boolean } {
  const n = draft.tasks.length
  const ok = !!draft.title && (!!draft.subject || changing) && n > 0
  const head = ok ? `${tasks(n)} ${n === 1 ? 'ist' : 'sind'} in Ordnung und ${n === 1 ? 'wird' : 'werden'} gespeichert.` : 'Nichts gespeichert.'
  return { text: problems.length ? `${head} ${problemsText(problems)}` : head, ok }
}

export function savedText(subject: string, { set, added, changed, removed }: Saved, problems: Problem[]): string {
  const news = [added && `${added} neu`, changed && `${changed} geändert`, removed && `${removed} entfernt`].filter(Boolean)
  const head = `Lernset „${set.title}“ (${subject}) gespeichert, Kennung ${set.id}: ${[...(news.length ? news : ['nichts Neues']), `jetzt ${tasks(set.tasks.length)}`].join(', ')}.`
  return problems.length ? `${head} ${problemsText(problems)}` : `${head} Es liegt unter „Lernen“, nenn es deinem Menschen als [[${set.title}]].`
}
