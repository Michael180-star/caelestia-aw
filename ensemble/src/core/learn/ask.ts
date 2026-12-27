import { createChannel, setThreadSession } from '../actions'
import { unstyled } from '../math'
import { store } from '../store'
import type { Engine, Settings } from '../types'
import { patchSubject } from './actions'
import { givenText, openAsk, pointIn, solutionOf, type Given, type Turn, type Verdict } from './turn'

type Lang = Settings['language']

export interface Asked {
  turn: Turn
  given: Given
  verdict: Verdict | null
}

export interface Marked {
  had: boolean[]
  text: string
}

export interface Request {
  text: string
  how?: string
}

const SAY = {
  de: {
    channel: 'Lernen: ',
    explain: (title: string) => `Erklär mir bitte genauer diese Frage aus ${title}:`,
    follow: (ask: string, said: string) => `Zur Frage „${ask}“: ${said}`,
    quoted: (title: string) => `„${title}“`,
    solution: 'Richtig ist',
    own: 'Meine Antwort',
    known: 'Im Lernset steht dazu',
    how: 'Erklär es kurz (höchstens 120 Wörter), in einfachen Worten und mit einem Beispiel. Antworte gleich hier: Schlag nichts nach und leg nichts an.',
    mark: (n: number, title: string) => `Prüf bitte meine ${n === 1 ? 'Antwort' : `${n} Antworten`} zu ${title}.`,
    question: 'Frage',
    points: 'Stichpunkte zu Frage',
    model: 'Musterantwort',
    form: 'Schreib zu jeder Frage zuerst eine Zeile genau in dieser Form, mit den Nummern der Stichpunkte, die in meiner Antwort dem Sinn nach stehen: „Frage 1: Punkte 1, 3“ oder „Frage 1: Punkte keine“. Darunter nach einer Leerzeile in höchstens drei Sätzen, was gut war und was gefehlt hat. Zähl nur, was wirklich dasteht, egal wie es formuliert ist. Antworte gleich hier: Schlag nichts nach und leg nichts an.',
  },
  en: {
    channel: 'Study: ',
    explain: (title: string) => `Please explain this question from ${title} in more detail:`,
    follow: (ask: string, said: string) => `About the question “${ask}”: ${said}`,
    quoted: (title: string) => `“${title}”`,
    solution: 'The answer',
    own: 'My answer',
    known: 'The study set says',
    how: 'Explain it briefly (at most 120 words), in simple words and with an example. Answer right here: don’t look anything up and don’t create anything.',
    mark: (n: number, title: string) => `Please mark my ${n === 1 ? 'answer' : `${n} answers`} on ${title}.`,
    question: 'Question',
    points: 'Points for question',
    model: 'Model answer',
    form: 'For each question, first write one line in exactly this form, with the numbers of the points my answer makes in substance: “Question 1: Points 1, 3” or “Question 1: Points none”. Below it, after an empty line, in at most three sentences, what was good and what was missing. Only count what is really there, however it is worded. Answer right here: don’t look anything up and don’t create anything.',
  },
}

const REST_MS = 3_600_000
const labelled = (label: string, text: string) => `${label}:${text.includes('\n') ? `\n${text}` : ` ${text.replace(/^- /, '')}`}`

const titles = (turns: Turn[], lang: Lang) => [...new Set(turns.map((x) => SAY[lang].quoted(x.set.title)))].join(', ')

const shown = ({ ask, ex }: Turn) => unstyled(openAsk(ask || ex.topic))

export function explainRequest({ turn, given, verdict }: Asked, lang: Lang): Request {
  const say = SAY[lang]
  const own = verdict?.right ? '' : givenText(turn, given)
  const known = [...turn.steps, turn.why].filter(Boolean).map((x) => `- ${x}`).join('\n')
  const facts = [labelled(say.solution, solutionOf(turn, pointIn(lang))), own && labelled(say.own, own)].filter(Boolean).join('\n')
  return { text: [say.explain(titles([turn], lang)), shown(turn), unstyled(facts)].join('\n\n'), how: [known && labelled(say.known, known), say.how].filter(Boolean).join('\n\n') }
}

export const followRequest = (turn: Turn, said: string, lang: Lang): Request => ({ text: SAY[lang].follow(shown(turn).split('\n')[0], said.trim()) })

export function gradeRequest(list: Pick<Asked, 'turn' | 'given'>[], lang: Lang): Request {
  const say = SAY[lang]
  const asked = list.map(({ turn, given }, i) => `${say.question} ${i + 1}: ${shown(turn)}\n${labelled(say.own, givenText(turn, given))}`)
  const wanted = list.flatMap(({ turn: { play } }, i) => {
    if (play.type !== 'explain') return []
    return [[`${say.points} ${i + 1}:`, ...play.points.map((p, at) => `${at + 1}. ${p}`), ...(play.answer ? [labelled(say.model, play.answer)] : [])].join('\n')]
  })
  return { text: [say.mark(list.length, titles(list.map((x) => x.turn), lang)), ...asked].join('\n\n'), how: [...wanted, say.form].join('\n\n') }
}

const MARK = /^[\s#>*_-]*(?:Frage|Question)\s*(\d+)[^\p{L}\d]+(?:Punkte?|Points?)\b[^\p{L}\d]*(.*)$/iu
const RANGE = /(\d+)\s*[–-]\s*(\d+)/g

function hadOf(text: string, count: number): boolean[] | null {
  if (/^(?:alle|all)\b/i.test(text)) return Array.from({ length: count }, () => true)
  const spread = text.replace(RANGE, (_, a: string, b: string) => Array.from({ length: Math.max(0, Math.min(Number(b), count) - Number(a) + 1) }, (_, i) => Number(a) + i).join(' '))
  const numbers = new Set((spread.match(/\d+/g) ?? []).map(Number))
  if (!numbers.size && !/^(?:keine?r?|none|no)\b/i.test(text)) return null
  return Array.from({ length: count }, (_, i) => numbers.has(i + 1))
}

export function readGrades(text: string, counts: number[]): (Marked | null)[] {
  const found: (Marked | null)[] = counts.map(() => null)
  let open: Marked | null = null
  for (const line of text.split('\n')) {
    const [, n, rest] = MARK.exec(line) ?? []
    if (n === undefined) {
      if (open) open.text += `${line}\n`
      continue
    }
    const count = counts[Number(n) - 1]
    const had = count === undefined ? null : hadOf(rest, count)
    open = had && { had, text: '' }
    if (open) found[Number(n) - 1] = open
  }
  return found.map((x) => x && { ...x, text: x.text.trim() })
}

export function learnThread(subjectId: string, now = Date.now()): string | null {
  const s = store.get()
  const subject = s.subjects[subjectId]
  if (!subject || subject.deletedAt) return null
  const known = subject.thread ? s.threads[subject.thread] : undefined
  if (known && !known.deletedAt) {
    for (const [engine, session] of Object.entries(known.sessions)) if (now - session.seenAt > REST_MS) setThreadSession(known.id, engine as Engine, null)
    return known.id
  }
  const thread = createChannel(SAY[s.settings.language].channel + subject.name)
  patchSubject(subjectId, { thread: thread.id })
  return thread.id
}
