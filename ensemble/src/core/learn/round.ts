import { daysBetween } from '../plan/days'
import { dayKey } from '../time'
import { gapsOf } from './format'
import { dueDay, isWeak, solidity, type LearnState } from './progress'
import { recall, type Review } from './recall'
import type { Card, Exercise, Gap, Kind, StudySet } from './types'

export type Mode = 'learn' | 'weak' | 'test'
export type Form = 'plain' | 'flip' | 'pick' | 'type' | 'bricks'

export interface Slot {
  set: string
  task: string
  seed: number
  form: Form
  again: boolean
}

export interface Answer {
  set: string
  task: string
  slot: number
  again: boolean
  right: boolean
  soft?: boolean
  given?: unknown
  before: Review | null
}

export interface Round {
  mode: Mode
  sets: string[]
  exam: string | null
  startedAt: number
  slots: Slot[]
  at: number
  answers: Answer[]
}

export interface Start {
  sets: string[]
  mode: Mode
  exam: string | null
  now: number
  seed: number
}

interface Ref {
  set: StudySet
  task: Exercise
  review: Review | null
}

const COST: Record<Kind, number> = { card: 1, choice: 1, gap: 1, order: 1.2, pairs: 1.5, sort: 1.5, balance: 1.8, calc: 2.5, explain: 3 }
const SIZE = { tasks: 12, cost: 14 }
const TRIAL = { tasks: 20, cost: 30 }
const ONLY_NEW = 10
const SOME_NEW = 4
const NEW_BEFORE_EXAM = [3, 8]
const SHAKY = 0.85
const BACK_AFTER = 4
const MAX_REPEATS = 3
const CHOICES = 4
const EXTRA_BRICKS = 4
const SHORT = { letters: 28, words: 3 }

export function randomFrom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const random = randomFrom(seed)
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function variants(answer: string): string[] {
  const parts = answer.split(/\s+(?:\/|oder|bzw\.|or)\s+/).map((p) => p.trim())
  const all = parts.flatMap((part) => {
    const [, name, inside] = /^(.+?)\s+\(([^()]+(?:\([^()]*\)[^()]*)*)\)$/.exec(part) ?? []
    return name ? [name, inside] : [part]
  })
  return [...new Set([answer, ...all])]
}

const typeable = (answer: string) => {
  const text = answer.replace(/\\ce\s*\{(.*?)\}(?=\$|$)/g, '$1').replace(/\$/g, '')
  return !/[\\{}\n]/.test(text) && text.length <= SHORT.letters && text.trim().split(/\s+/).length <= SHORT.words
}

const others = (card: Card, set: StudySet) => (card.group ? [...new Set(set.tasks.flatMap((t) => (t.kind === 'card' && t.group === card.group && t.answer !== card.answer ? [t.answer] : [])))] : [])

export function formOf(ex: Exercise, review: Review | null, set: StudySet, mode: Mode): Form {
  const known = !!review?.hits
  if (ex.kind === 'gap') return mode === 'test' || known || (ex.wrong?.length ?? 0) < 2 ? 'type' : 'bricks'
  if (ex.kind !== 'card') return 'plain'
  const pick = others(ex, set).length >= 2
  if (mode === 'test') return typeable(ex.answer) ? 'type' : pick ? 'pick' : 'flip'
  if (!known && pick) return 'pick'
  return known && typeable(ex.answer) ? 'type' : 'flip'
}

export function choicesOf(card: Card, set: StudySet, seed: number): { text: string; right: boolean }[] {
  const wrong = shuffled(others(card, set), seed).slice(0, CHOICES - 1)
  return shuffled([{ text: card.answer, right: true }, ...wrong.map((text) => ({ text, right: false }))], seed + 1)
}

export function bricksOf(gap: Gap, seed: number): string[] {
  return shuffled([...gapsOf(gap.ask).map((g) => g[0]), ...shuffled(gap.wrong ?? [], seed).slice(0, EXTRA_BRICKS)], seed + 1)
}

function limited(size: { tasks: number; cost: number }) {
  const picked: Ref[] = []
  let cost = 0
  const take = (list: Ref[], count = Infinity) => {
    let n = 0
    for (const ref of list) {
      if (n >= count || picked.length >= size.tasks) return
      if (picked.includes(ref)) continue
      const next = cost + COST[ref.task.kind]
      if (picked.length && next > size.cost) return
      picked.push(ref)
      cost = next
      n++
    }
  }
  return { picked, take, spent: () => cost }
}

const byNeed = (now: number) => (a: Ref, b: Ref) => solidity(a.review ?? undefined, now) - solidity(b.review ?? undefined, now)

function toLearn(refs: Ref[], now: number, exam: string | null): Ref[] {
  const today = dayKey(now)
  const due = refs.filter((r) => r.review && dueDay(r.review, exam) <= today).sort(byNeed(now))
  const fresh = refs.filter((r) => !r.review)
  if (!due.length && !fresh.length) {
    const ahead = limited(SIZE)
    ahead.take([...refs].sort(byNeed(now)))
    return ahead.picked
  }
  const days = exam ? Math.max(1, daysBetween(today, exam) - 1) : 0
  const share = !due.length ? ONLY_NEW : days ? Math.min(NEW_BEFORE_EXAM[1], Math.max(NEW_BEFORE_EXAM[0], Math.ceil(fresh.length / days))) : SOME_NEW
  const reserved = fresh.slice(0, share)
  const room = limited({ tasks: SIZE.tasks - reserved.length, cost: SIZE.cost - reserved.reduce((n, r) => n + COST[r.task.kind], 0) })
  if (due.length) room.take(due)
  const all = limited(SIZE)
  all.take(room.picked)
  all.take(fresh, ONLY_NEW)
  return all.picked
}

function toTest(refs: Ref[], seed: number): Ref[] {
  const fair = refs.filter((r) => formOf(r.task, null, r.set, 'test') !== 'flip')
  const pool = shuffled(fair.length ? fair : refs, seed)
  const topics = [...new Set(refs.map((r) => `${r.set.id}/${r.task.topic}`))].map((topic) => pool.filter((r) => `${r.set.id}/${r.task.topic}` === topic))
  const turns = Array.from({ length: Math.max(0, ...topics.map((t) => t.length)) }, (_, i) => topics.flatMap((t) => t[i] ?? []))
  const all = limited(TRIAL)
  all.take(turns.flat())
  return all.picked
}

const WARM: Kind[] = ['card', 'choice', 'gap', 'pairs', 'sort', 'order']

function arranged(refs: Ref[]): Ref[] {
  const rest = [...refs]
  const out: Ref[] = []
  while (rest.length) {
    const last = out.at(-1)?.task
    const tests: ((t: Exercise) => boolean)[] = last
      ? [(t) => t.topic !== last.topic && t.kind !== last.kind, (t) => t.kind !== last.kind, (t) => t.topic !== last.topic, () => true]
      : [(t) => WARM.includes(t.kind) && t.level !== 3, (t) => WARM.includes(t.kind), () => true]
    const i = tests.map((test) => rest.findIndex((r) => test(r.task))).find((n) => n !== -1)!
    out.push(...rest.splice(i, 1))
  }
  return out
}

export function startRound(s: LearnState, { sets, mode, exam, now, seed }: Start): Round | null {
  const refs: Ref[] = sets.flatMap((id) => (s.sets[id] ? s.sets[id].tasks.map((task) => ({ set: s.sets[id], task, review: s.reviews[id]?.[task.id] ?? null })) : []))
  const shaky = () => {
    const weak = limited(SIZE)
    weak.take(refs.filter((r) => r.review && (isWeak(r.review) || recall(r.review, now) < SHAKY)).sort(byNeed(now)))
    return weak.picked
  }
  const picked = mode === 'learn' ? toLearn(refs, now, exam) : mode === 'weak' ? shaky() : toTest(refs, seed)
  if (!picked.length) return null
  const slots = arranged(picked).map(({ set, task, review }, i): Slot => ({ set: set.id, task: task.id, seed: seed * 1000 + i, form: formOf(task, review, set, mode), again: false }))
  return { mode, sets, exam, startedAt: now, slots, at: 0, answers: [] }
}

export const current = (round: Round): Slot | null => round.slots[round.at] ?? null
export const finished = (round: Round): boolean => round.at >= round.slots.length
export const advance = (round: Round): Round => ({ ...round, at: round.at + 1 })

const same = (a: { set: string; task: string }) => (b: { set: string; task: string }) => a.set === b.set && a.task === b.task

export function answered(round: Round, { right, before, soft, given }: Pick<Answer, 'right' | 'before' | 'soft' | 'given'>): Round {
  const slot = round.slots[round.at]
  const answer: Answer = { set: slot.set, task: slot.task, slot: round.at, again: slot.again, right, before, ...(soft ? { soft } : {}), ...(given === undefined ? {} : { given }) }
  const repeats = round.slots.filter((x) => x.again && same(slot)(x)).length
  const slots = [...round.slots]
  if (!right && round.mode !== 'test' && repeats < MAX_REPEATS) slots.splice(Math.min(round.at + BACK_AFTER, slots.length), 0, { ...slot, seed: slot.seed + 97 * (repeats + 1), again: true })
  return { ...round, slots, answers: [...round.answers, answer] }
}

export function corrected(round: Round): Round {
  const last = round.answers.at(-1)
  if (!last || last.right) return round
  const extra = round.slots.findIndex((x, i) => i > last.slot && x.again && same(last)(x))
  return { ...round, slots: round.slots.filter((_, i) => i !== extra), answers: [...round.answers.slice(0, -1), { ...last, right: true, soft: true }] }
}

export function progressOf(round: Round): { done: number; total: number } {
  const tasks = round.slots.filter((x) => !x.again)
  const open = (x: Slot) => round.slots.some((y, i) => same(x)(y) && !round.answers.some((a) => a.slot === i))
  return { done: tasks.filter((x) => !open(x)).length, total: tasks.length }
}

export interface Summary {
  right: number
  total: number
  missed: { set: string; task: string }[]
}

export function summaryOf(round: Round): Summary {
  const first = round.answers.filter((a) => !a.again)
  return { right: first.filter((a) => a.right).length, total: first.length, missed: first.filter((a) => !a.right).map(({ set, task }) => ({ set, task })) }
}
