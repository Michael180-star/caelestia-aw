import type { Values } from './calc'
import { showNumber } from './calc'
import { readEquation, type Tally } from './chem'
import { checkBalance, checkCalc, checkGap, sameText, wordsOf, type Match, type Slip } from './check'
import { coefficientsOf, draw, fill, GAP, gapsOf, solve } from './format'
import { bricksOf, choicesOf, randomFrom, shuffled, variants, type Slot } from './round'
import type { Exercise, Option, StudySet } from './types'

export type Rate = 1 | 2 | 3
type Place = number | null

export type Play =
  | { type: 'flip'; answer: string }
  | { type: 'pick'; options: Option[]; many: boolean }
  | { type: 'write'; wanted: string[] }
  | { type: 'gaps'; wanted: string[][]; bricks: string[] | null }
  | { type: 'pairs'; left: string[]; right: string[]; wanted: number[] }
  | { type: 'sort'; items: string[]; groups: string[]; wanted: number[] }
  | { type: 'order'; steps: string[]; wanted: number[] }
  | { type: 'calc'; values: Values; wanted: number; unit: string }
  | { type: 'balance'; parts: string[]; left: number; arrow: string; wanted: number[] }
  | { type: 'explain'; points: string[]; answer: string }

export type Given =
  | { type: 'flip'; rate: Rate | null }
  | { type: 'pick'; picks: number[] }
  | { type: 'write'; text: string }
  | { type: 'gaps'; texts: string[] }
  | { type: 'pairs'; to: Place[] }
  | { type: 'sort'; to: Place[] }
  | { type: 'order'; order: number[] }
  | { type: 'calc'; text: string }
  | { type: 'balance'; texts: string[] }
  | { type: 'explain'; text: string; had: boolean[] }

export type Note = Slip | { type: 'typo'; wanted: string } | { type: 'atoms'; off: Tally } | { type: 'reduce' }

export interface Verdict {
  right: boolean
  soft: boolean
  each?: boolean[]
  note?: Note
}

export interface Turn {
  set: StudySet
  slot: Slot
  ex: Exercise
  ask: string
  hint: string
  why: string
  steps: string[]
  play: Play
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

function mixed(n: number, seed: number): number[] {
  const order = shuffled(range(n), seed)
  return n > 1 && order.every((x, i) => x === i) ? [...order.slice(1), order[0]] : order
}

function playOf(set: StudySet, ex: Exercise, { form, seed }: Slot): Play {
  switch (ex.kind) {
    case 'card':
      if (form === 'pick') return { type: 'pick', options: choicesOf(ex, set, seed), many: false }
      return form === 'type' ? { type: 'write', wanted: variants(ex.answer) } : { type: 'flip', answer: ex.answer }
    case 'choice':
      return { type: 'pick', options: shuffled(ex.options, seed), many: ex.options.filter((o) => o.right).length > 1 }
    case 'gap':
      return { type: 'gaps', wanted: gapsOf(ex.ask), bricks: form === 'bricks' ? bricksOf(ex, seed) : null }
    case 'pairs': {
      const [left, right] = [shuffled(ex.pairs, seed), shuffled(ex.pairs, seed + 1)]
      return { type: 'pairs', left: left.map(([a]) => a), right: right.map(([, b]) => b), wanted: left.map((p) => right.indexOf(p)) }
    }
    case 'sort': {
      const items = shuffled(ex.groups.flatMap((g, at) => g.items.map((text) => ({ text, at }))), seed)
      return { type: 'sort', items: items.map((i) => i.text), groups: ex.groups.map((g) => g.name), wanted: items.map((i) => i.at) }
    }
    case 'order': {
      const order = mixed(ex.steps.length, seed)
      return { type: 'order', steps: order.map((i) => ex.steps[i]), wanted: range(ex.steps.length).map((i) => order.indexOf(i)) }
    }
    case 'calc': {
      const values = draw(ex, randomFrom(seed))
      return { type: 'calc', values, wanted: solve(ex, values), unit: ex.unit ?? '' }
    }
    case 'balance': {
      const { left, right } = readEquation(ex.equation)
      return { type: 'balance', parts: [...left, ...right].map((s) => s.text), left: left.length, arrow: ex.equation.includes('<=>') ? '<=>' : '->', wanted: coefficientsOf(ex.equation) }
    }
    case 'explain':
      return { type: 'explain', points: ex.points, answer: ex.answer ?? '' }
  }
}

export const pointIn = (lang: 'de' | 'en') => (lang === 'en' ? '.' : ',')

export function turnOf(set: StudySet, slot: Slot, point = ','): Turn | null {
  const ex = set.tasks.find((t) => t.id === slot.task)
  if (!ex) return null
  const play = playOf(set, ex, slot)
  const say = (text: string | undefined) => (text && play.type === 'calc' ? fill(text, play.values, play.wanted, point) : (text ?? ''))
  return { set, slot, ex, ask: say(ex.ask), hint: say(ex.hint), why: say(ex.why), steps: ex.kind === 'calc' ? ex.steps.map(say) : [], play }
}

export function blank(play: Play): Given {
  switch (play.type) {
    case 'flip':
      return { type: 'flip', rate: null }
    case 'pick':
      return { type: 'pick', picks: [] }
    case 'gaps':
      return { type: 'gaps', texts: play.wanted.map(() => '') }
    case 'pairs':
      return { type: 'pairs', to: play.left.map(() => null) }
    case 'sort':
      return { type: 'sort', to: play.items.map(() => null) }
    case 'order':
      return { type: 'order', order: [] }
    case 'balance':
      return { type: 'balance', texts: play.parts.map(() => '') }
    case 'explain':
      return { type: 'explain', text: '', had: play.points.map(() => false) }
    default:
      return { type: play.type, text: '' }
  }
}

export function complete(play: Play, given: Given): boolean {
  switch (given.type) {
    case 'flip':
      return given.rate !== null
    case 'pick':
      return given.picks.length > 0
    case 'write':
    case 'calc':
      return !!given.text.trim()
    case 'gaps':
      return given.texts.every((t) => t.trim())
    case 'pairs':
    case 'sort':
      return given.to.every((to) => to !== null)
    case 'order':
      return play.type === 'order' && given.order.length === play.steps.length
    default:
      return true
  }
}

const verdict = (right: boolean, soft = false, more: Pick<Verdict, 'each' | 'note'> = {}): Verdict => ({ right, soft: right && soft, ...more })
const matched = (match: Match, more: Pick<Verdict, 'each'>, wanted: string) => verdict(match !== 'wrong', match === 'typo', { ...more, ...(match === 'typo' ? { note: { type: 'typo', wanted } } : {}) })
const placed = (given: Place[], wanted: number[]) => {
  const each = wanted.map((w, i) => given[i] === w)
  return verdict(each.every(Boolean), false, { each })
}

export function judge({ set, ex, play }: Turn, given: Given): Verdict | null {
  switch (play.type) {
    case 'flip':
      return given.type === 'flip' && given.rate ? verdict(given.rate > 1, given.rate === 2) : null
    case 'pick': {
      const picks = given.type === 'pick' ? given.picks : []
      const each = play.options.map((o, i) => o.right === picks.includes(i))
      return verdict(each.every(Boolean), false, { each })
    }
    case 'write':
      return matched(sameText(given.type === 'write' ? given.text : '', play.wanted, wordsOf(set.tasks)), {}, play.wanted.at(-1)!)
    case 'gaps': {
      if (ex.kind !== 'gap') return null
      const { verdict: match, each } = checkGap(ex, given.type === 'gaps' ? given.texts : [], wordsOf(set.tasks))
      return matched(match, { each: each.map((e) => e !== 'wrong') }, play.wanted[each.indexOf('typo')]?.[0] ?? '')
    }
    case 'pairs':
    case 'sort':
      return placed(given.type === play.type ? given.to : [], play.wanted)
    case 'order':
      return placed(given.type === 'order' ? given.order : [], play.wanted)
    case 'calc': {
      if (ex.kind !== 'calc' || given.type !== 'calc') return null
      const { verdict: found, slip } = checkCalc(ex, play.values, given.text)
      return found === 'unreadable' ? null : verdict(found === 'right', false, slip ? { note: slip } : {})
    }
    case 'balance': {
      if (ex.kind !== 'balance' || given.type !== 'balance') return null
      const { verdict: found, off } = checkBalance(ex.equation, given.texts)
      if (found === 'unreadable') return null
      if (found === 'reduce') return verdict(true, true, { note: { type: 'reduce' } })
      return verdict(found === 'right', false, off ? { note: { type: 'atoms', off } } : {})
    }
    case 'explain': {
      const had = given.type === 'explain' ? given.had : []
      const hit = play.points.filter((_, i) => had[i]).length
      return verdict(hit * 2 > play.points.length, hit < play.points.length, { each: play.points.map((_, i) => !!had[i]) })
    }
  }
}

const bullets = (list: string[]) => list.map((x) => `- ${x}`).join('\n')

const EMPTY = '___'

export const openAsk = (ask: string) => ask.replace(GAP, EMPTY)

function filled(ask: string, texts: string[]): string {
  let at = 0
  return ask.replace(GAP, () => `**${texts[at++]?.trim() || EMPTY}**`)
}

function equation({ parts, left, arrow }: Extract<Play, { type: 'balance' }>, numbers: string[]): string {
  const side = (from: number, to: number) => parts.slice(from, to).map((p, i) => (Number(numbers[from + i] || 1) === 1 ? p : `${numbers[from + i]} ${p}`)).join(' + ')
  return `$\\ce{${side(0, left)} ${arrow} ${side(left, parts.length)}}$`
}

const measured = (text: string, unit: string) => (unit ? `${text} ${unit}` : text)

export function solutionOf({ ask, play }: Turn, point = ','): string {
  switch (play.type) {
    case 'flip':
      return play.answer
    case 'pick':
      return bullets(play.options.filter((o) => o.right).map((o) => o.text))
    case 'write':
      return play.wanted[0]
    case 'gaps':
      return filled(ask, play.wanted.map((w) => w[0]))
    case 'pairs':
      return bullets(play.left.map((a, i) => `${a}: ${play.right[play.wanted[i]]}`))
    case 'sort':
      return bullets(play.groups.map((g, at) => `${g}: ${play.items.filter((_, i) => play.wanted[i] === at).toSorted().join(', ')}`))
    case 'order':
      return play.wanted.map((at, i) => `${i + 1}. ${play.steps[at]}`).join('\n')
    case 'calc':
      return measured(showNumber(play.wanted, { point }), play.unit)
    case 'balance':
      return equation(play, play.wanted.map(String))
    case 'explain':
      return play.answer || bullets(play.points)
  }
}

function touched(given: Given): boolean {
  if ('texts' in given) return given.texts.some((t) => t.trim())
  if ('to' in given) return given.to.some((to) => to !== null)
  return true
}

export function givenText({ ask, play }: Turn, given: Given): string {
  if (!touched(given)) return ''
  switch (given.type) {
    case 'flip':
      return ''
    case 'pick':
      return play.type === 'pick' ? bullets(given.picks.map((i) => play.options[i].text)) : ''
    case 'gaps':
      return filled(ask, given.texts)
    case 'pairs':
      return play.type === 'pairs' ? bullets(play.left.map((a, i) => `${a}: ${given.to[i] === null ? '…' : play.right[given.to[i]]}`)) : ''
    case 'sort':
      return play.type === 'sort' ? bullets(play.groups.map((g, at) => `${g}: ${play.items.filter((_, i) => given.to[i] === at).join(', ') || '…'}`)) : ''
    case 'order':
      return play.type === 'order' ? given.order.map((at, i) => `${i + 1}. ${play.steps[at]}`).join('\n') : ''
    case 'calc':
      return play.type === 'calc' && given.text.trim() ? measured(given.text.trim(), /\p{L}/u.test(given.text) ? '' : play.unit) : given.text.trim()
    case 'balance':
      return play.type === 'balance' ? equation(play, given.texts.map((t) => t.trim())) : ''
    default:
      return given.text.trim()
  }
}

const MOST = 4

export function worth(ex: Exercise): number {
  if (ex.kind === 'card' || ex.kind === 'choice') return 1
  if (ex.kind === 'gap') return Math.min(MOST, gapsOf(ex.ask).length)
  return ex.kind === 'explain' ? Math.min(MOST, ex.points.length) : 2
}

export function pointsFor({ ex }: Turn, given: Given, found: Verdict | null): number {
  const all = worth(ex)
  if (!found) return 0
  if (found.right && given.type !== 'explain') return found.note?.type === 'reduce' ? all - 1 : all
  if (given.type === 'calc') return found.note ? 1 : 0
  if (given.type === 'pick' || !found.each) return 0
  return Math.floor((all * found.each.filter(Boolean).length) / found.each.length)
}
