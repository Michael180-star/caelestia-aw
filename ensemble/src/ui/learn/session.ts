import { openJob } from '../../core/actions'
import { readGrades, type Marked, type Request } from '../../core/learn/ask'
import { goalOf, levelOf, type LearnState } from '../../core/learn/progress'
import type { Grade } from '../../core/learn/recall'
import { advance, answered, corrected, current, startRound, type Answer, type Round, type Start } from '../../core/learn/round'
import { blank, judge, pointIn, pointsFor, turnOf, worth, type Given, type Turn, type Verdict } from '../../core/learn/turn'
import type { State } from '../../core/store'
import { planAnswer, type Answer as Reply } from '../plan/ask'
import type { Cheer } from '../plan/cheer'

export type Stage = 'ask' | 'compare' | 'told' | 'end'

export interface Step {
  turn: Turn
  given: Given
  verdict: Verdict | null
}

export interface Ask {
  step: number
  kind: 'explain' | 'grade'
  request: Request
  said?: string
  job: string | null
  mark?: Marked | null
}

export interface Session {
  round: Round
  stage: Stage
  turn: Turn | null
  given: Given | null
  told: Verdict | null
  helped: boolean
  unclear: boolean
  trail: Step[]
  asks: Ask[]
  ready: number
  endedAt: number | null
  block?: string
  ticked: string | null
  cheer: Cheer | null
}

export type Source = LearnState & Pick<State, 'settings'>

const MISS: Verdict = { right: false, soft: false }

export function levelNow(s: LearnState, ids: string[], now: number) {
  const sets = ids.flatMap((id) => s.sets[id] ?? [])
  return levelOf(s, sets, now, goalOf(s, sets, now))
}

function show(x: Session, s: Source, now: number): Session {
  let { round } = x
  for (let slot = current(round); slot; slot = current(round)) {
    const set = s.sets[slot.set]
    const turn = set && turnOf(set, slot, pointIn(s.settings.language))
    if (turn) return { ...x, round, stage: 'ask', turn, given: blank(turn.play), told: null, helped: false, unclear: false }
    round = advance(round)
  }
  return { ...x, round, stage: 'end', turn: null, given: null, told: null, endedAt: now }
}

export function begin(s: Source, start: Start, block?: string): Session | null {
  const round = startRound(s, start)
  if (!round) return null
  const x = show({ round, stage: 'ask', turn: null, given: null, told: null, helped: false, unclear: false, trail: [], asks: [], ready: levelNow(s, start.sets, start.now).ready, endedAt: null, block, ticked: null, cheer: null }, s, start.now)
  return x.turn ? x : null
}

export const next = (x: Session, s: Source, now: number): Session => show({ ...x, round: advance(x.round) }, s, now)

function note(x: Session, s: Source, found: Verdict): Session {
  const { turn, given } = x
  if (!turn || !given) return x
  const verdict = x.helped && found.right ? { ...found, soft: true } : found
  const before = s.reviews[turn.slot.set]?.[turn.slot.task] ?? null
  return { ...x, stage: 'told', told: verdict, unclear: false, round: answered(x.round, { right: verdict.right, soft: verdict.soft, before, given }), trail: [...x.trail, { turn, given, verdict }] }
}

export function check(x: Session, s: Source, now = Date.now()): Session {
  if (x.stage !== 'ask' || !x.turn || !x.given) return x
  const trial = x.round.mode === 'test'
  const { type } = x.turn.play
  if (type === 'flip' || (type === 'explain' && !trial)) return { ...x, stage: 'compare' }
  const found = judge(x.turn, x.given)
  if (!trial) return found ? note(x, s, found) : { ...x, unclear: true }
  return next(note(x, s, found ?? MISS), s, now)
}

export function turnOver(x: Session): Session {
  if (x.stage !== 'ask' || x.round.mode === 'test' || x.turn?.play.type !== 'write' || x.turn.ex.kind !== 'card') return x
  return { ...x, stage: 'compare', unclear: false, turn: { ...x.turn, play: { type: 'flip', answer: x.turn.ex.answer } }, given: { type: 'flip', rate: null } }
}

export function pass(x: Session, s: Source, now = Date.now()): Session {
  if (x.stage !== 'ask' || !x.turn || !x.given) return x
  if (x.turn.play.type === 'flip' || x.turn.play.type === 'explain') return check(x, s, now)
  const told = note(x, s, { ...MISS, each: judge(x.turn, x.given)?.each })
  return x.round.mode === 'test' ? next(told, s, now) : told
}

export function settle(x: Session, s: Source, now = Date.now()): Session {
  if (x.stage !== 'compare' || !x.turn || !x.given) return x
  const found = judge(x.turn, x.given)
  return found ? next(note(x, s, found), s, now) : x
}

export function overrule(x: Session): Session {
  if (x.stage !== 'told' || !x.told || x.told.right) return x
  const told: Verdict = { right: true, soft: true }
  return { ...x, told, round: corrected(x.round), trail: x.trail.map((step, i) => (i === x.trail.length - 1 ? { ...step, verdict: told } : step)) }
}

export const gradeOf = ({ right, soft }: Pick<Answer, 'right' | 'soft'>): Grade => (right ? (soft ? 2 : 3) : 1)

export function inARow({ round }: Session): number {
  const last = round.answers.findLastIndex((a) => !a.right)
  return round.answers.length - 1 - last
}

export const missedOf = (x: Session): Step[] => x.trail.filter(({ turn, verdict }) => !turn.slot.again && !verdict?.right)

export const stepNow = (x: Session): number => (x.stage === 'told' ? x.trail.length - 1 : x.trail.length)

const isMarked = (x: Session, step: number) => x.asks.some((a) => a.step === step && a.mark)

export const openSteps = (x: Session): number[] => x.trail.flatMap(({ given }, i) => (given.type === 'explain' && given.text.trim() && !given.had.some(Boolean) && !isMarked(x, i) ? [i] : []))

const isBusy = (s: Pick<State, 'jobs'>, { job }: Ask) => job === null || (!!s.jobs[job] && openJob(s.jobs[job]))

export const nextAsk = (x: Session, s: Pick<State, 'jobs'>): Ask | null => (x.asks.some((a) => a.job !== null && isBusy(s, a)) ? null : (x.asks.find((a) => a.job === null) ?? null))

export const marking = (x: Session, s: Pick<State, 'jobs'>, step?: number): boolean => x.asks.some((a) => a.kind === 'grade' && a.mark === undefined && (step === undefined || a.step === step) && isBusy(s, a))

export function pointsOf(step: Step): number {
  if (step.given.type === 'explain') return step.given.text.trim() ? pointsFor(step.turn, step.given, judge(step.turn, step.given)) : 0
  return pointsFor(step.turn, step.given, step.verdict)
}

export function replyTo(x: Session, ask: Ask, s: Pick<State, 'jobs' | 'messages' | 'live'>): Reply {
  const own = planAnswer(s, ask.job)
  if (own?.state === 'working') return { ...own, text: s.live[ask.job!]?.text ?? '' }
  if (own?.state === 'done') return own.text ? { ...own, text: ask.mark?.text || own.text } : { ...own, state: 'failed' }
  if (own) return own
  if (ask.job) return { state: 'failed', text: '', activity: null }
  const held = x.asks.map((a) => planAnswer(s, a.job)?.state).find((state) => state === 'waiting' || state === 'asks')
  return { state: held ?? 'working', text: '', activity: null }
}

export function marked(x: Session, job: string, text: string): Session {
  const mine = x.asks.filter((a) => a.job === job && a.kind === 'grade')
  const points = ({ given }: Pick<Session, 'given'>) => (given?.type === 'explain' ? given.had.length : 0)
  const marks = readGrades(text, mine.map((a) => points(x.trail[a.step] ?? x)))
  const asks = x.asks.map((a) => (mine.includes(a) ? { ...a, mark: marks[mine.indexOf(a)] } : a))
  const taken = <T extends Pick<Session, 'given'>>(at: T, step: number): T => {
    const mark = asks.find((a) => a.job === job && a.step === step)?.mark
    return mark && at.given?.type === 'explain' ? { ...at, given: { ...at.given, had: mark.had } } : at
  }
  const trail = x.round.mode === 'test' ? x.trail.map(taken) : x.trail
  return x.stage === 'compare' ? taken({ ...x, asks, trail }, trail.length) : { ...x, asks, trail }
}

export function scoreOf({ trail }: Session): { points: number; total: number } {
  return { points: trail.reduce((n, step) => n + pointsOf(step), 0), total: trail.reduce((n, { turn }) => n + worth(turn.ex), 0) }
}

export function topicsOf({ trail }: Session): { topic: string; points: number; total: number }[] {
  const all = new Map<string, { topic: string; points: number; total: number }>()
  for (const step of trail) {
    const { topic } = step.turn.ex
    const seen = all.get(topic) ?? { topic, points: 0, total: 0 }
    all.set(topic, { topic, points: seen.points + pointsOf(step), total: seen.total + worth(step.turn.ex) })
  }
  return [...all.values()].sort((a, b) => a.points / a.total - b.points / b.total)
}
