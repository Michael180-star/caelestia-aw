import { evaluate, readNumber, readNumbers, type Values } from './calc'
import { flat, isFormula, readEquation, tally, type Tally } from './chem'
import { coefficientsOf, gapsOf, solve, toleranceOf } from './format'
import type { Calc, Exercise, Gap } from './types'

export type Match = 'right' | 'typo' | 'wrong'

const open = (text: string) => text.replace(/\\ce\s*\{(.*?)\}(?=\$|$)/gs, '$1').replace(/\$/g, '').trim()

const bare = (text: string) =>
  open(text)
    .replace(/\*/g, '')
    .replace(/[₀-₉]/g, (c) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c)))
    .replace(/[⁰¹²³⁴-⁹⁺⁻]/g, (c) => '0123456789+-'['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'.indexOf(c)])
    .trim()

const UMLAUTS: Record<string, string> = { ae: 'ä', oe: 'ö', ue: 'ü', ß: 'ss' }
const PLAIN: Record<string, string> = { ä: 'a', ö: 'o', ü: 'u' }

const letters = (word: string) => (word.length < 4 ? word : word.replace(/c(?![hk])/g, (_, at: number) => ('eiyä'.includes(word[at + 1] ?? ' ') ? 'z' : 'k')))

const spelled = (text: string) => text.toLowerCase().replace(/ae|oe|ue|ß/g, (c) => UMLAUTS[c])

function words(text: string): string[] {
  const all = spelled(bare(text))
    .replace(/[−–—]/g, '-')
    .split(/[\s\-/,;:.!?„“"'()[\]]+/)
    .filter(Boolean)
    .map(letters)
  return all.length > 1 && /^(?:der|die|das|den|dem|des|ein|eine|einen|einem|einer|the|an?)$/.test(all[0]) ? all.slice(1) : all
}

const VOWELS = 'aeiou'
const ROWS = ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnm']
const place = (c: string): [number, number] | null => {
  const row = ROWS.findIndex((r) => r.includes(c))
  return row === -1 ? null : [row, ROWS[row].indexOf(c) + row * 0.5]
}
const near = (a: string, b: string) => {
  const [p, q] = [place(a), place(b)]
  return !!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1
}

const TWINS = [['protolyse', 'proteolyse']]
const twin = (a: string, b: string) => TWINS.some((t) => t.every((x) => a.includes(x) || b.includes(x)) && !t.every((x) => a.includes(x)))

function slipped(given: string, wanted: string): boolean {
  if (/\d/.test(given + wanted) || /^[ivx]+$/.test(wanted) || twin(given, wanted)) return false
  let at = 0
  while (at < Math.min(given.length, wanted.length) && given[at] === wanted[at]) at++
  const [g, w] = [given.slice(at), wanted.slice(at)]
  const inside = wanted.length >= 6 && at >= 2 && wanted.length - at > 3
  if (g.length === w.length) {
    if (g[0] === w[1] && g[1] === w[0] && g.slice(2) === w.slice(2)) return inside
    if (g.slice(1) === w.slice(1) && wanted.length >= 4 && (PLAIN[g[0]] ?? g[0]) === (PLAIN[w[0]] ?? w[0])) return true
    return inside && g.slice(1) === w.slice(1) && near(g[0], w[0]) && !(VOWELS.includes(g[0]) && VOWELS.includes(w[0]))
  }
  const missing = g === w.slice(1)
  if (!missing && g.slice(1) !== w) return false
  const c = missing ? w[0] : g[0]
  if (c === wanted[at - 1] && wanted.length >= 5) return true
  return missing ? inside : wanted.length >= 6 && at >= 2 && wanted.length - at >= 3 && !VOWELS.includes(c)
}

const UNIT = /^([-−+]?[\d.,]+(?:\s*[·*x×]\s*10\s*\^?[-−+]?\d+|[eE][-+]?\d+)?)\s*(.*)$/

function sameNumber(given: string, wanted: string): boolean | null {
  const value = readNumber(wanted)
  if (value === null || !/^[-−+]?[\d.,]/.test(wanted) || /^[-−+]?[\d.,]+\p{L}/u.test(wanted)) return null
  const unit = UNIT.exec(wanted)?.[2] ?? ''
  const typed = UNIT.exec(given)?.[2] ?? ''
  if (unit && typed && spelled(unit).replace(/\s/g, '') !== spelled(typed).replace(/\s/g, '')) return false
  return readNumbers(given).some((x) => readNumbers(wanted).some((w) => Math.abs(x - w) <= 1e-9 * Math.max(1, Math.abs(w))))
}

function match(given: string, wanted: string, known: ReadonlySet<string>): Match {
  const [a, b] = [bare(given), bare(wanted)]
  if (!a) return 'wrong'
  const number = sameNumber(open(given), open(wanted))
  if (number !== null) return number ? 'right' : 'wrong'
  if (isFormula(b)) {
    if (flat(a) === flat(b)) return 'right'
    return /^[A-Z]{3,}$/.test(b) && !isFormula(a) && a.toLowerCase() === b.toLowerCase() ? 'right' : 'wrong'
  }
  const [x, y] = [words(given), words(wanted)]
  if (x.join('') === y.join('') && x.length) return 'right'
  if (x.length !== y.length) return 'wrong'
  const off = x.map((_, i) => i).filter((i) => x[i] !== y[i])
  return off.length === 1 && slipped(x[off[0]], y[off[0]]) && !known.has(x[off[0]]) ? 'typo' : 'wrong'
}

export function sameText(given: string, wanted: string[], known: ReadonlySet<string>): Match {
  const all = wanted.map((w) => match(given, w, known))
  return all.includes('right') ? 'right' : all.includes('typo') ? 'typo' : 'wrong'
}

const texts = (value: unknown): string[] => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [])

export function wordsOf(tasks: Exercise[]): Set<string> {
  return new Set(tasks.flatMap(({ id: _id, figure: _figure, ...rest }) => texts(rest).flatMap((t) => words(t.replace(/\[\[|\]\]|\|/g, ' ')))))
}

export function checkGap(ex: Gap, given: string[], known: ReadonlySet<string>): { verdict: Match; each: Match[] } {
  const each = gapsOf(ex.ask).map((wanted, i) => sameText(given[i] ?? '', wanted, known))
  return { verdict: each.includes('wrong') ? 'wrong' : each.includes('typo') ? 'typo' : 'right', each }
}

export type Slip = { type: 'own'; text: string } | { type: 'power'; by: number } | { type: 'upside' } | { type: 'sign' } | { type: 'near' }

export interface CalcCheck {
  verdict: 'right' | 'wrong' | 'unreadable'
  wanted: number
  slip?: Slip
}

export function workOut(text: string): number | null {
  try {
    const x = evaluate(text.trim().replace(/^=/, ''), {})
    return Number.isFinite(x) ? x : null
  } catch {
    return null
  }
}

export function checkCalc(ex: Calc, values: Values, given: string): CalcCheck {
  const wanted = solve(ex, values)
  const worked = readNumbers(given).length ? null : workOut(given)
  const found = worked === null ? readNumbers(given) : [worked]
  if (!found.length) return { verdict: 'unreadable', wanted }
  const close = (x: number, to: number, times = 1) => Math.abs(x - to) <= toleranceOf(ex, to) * times + 1e-12
  if (found.some((x) => close(x, wanted))) return { verdict: 'right', wanted }
  const x = found[0]
  const power = wanted && x ? Math.round(Math.log10(Math.abs(x / wanted))) : 0
  const shifted = power && Math.abs(power) <= 6 && close(x / 10 ** power, wanted)
  const own = ex.slips.find(([formula]) => {
    try {
      return close(x, evaluate(formula, values))
    } catch {
      return false
    }
  })
  const slip = ((): Slip | undefined => {
    if (own) return { type: 'own', text: own[1] }
    if (shifted && Math.abs(power) === 3) return { type: 'power', by: power }
    if (wanted && Math.abs(wanted) !== 1 && close(1 / x, wanted)) return { type: 'upside' }
    if (shifted) return { type: 'power', by: power }
    if (close(-x, wanted)) return { type: 'sign' }
    return close(x, wanted, 3) ? { type: 'near' } : undefined
  })()
  return { verdict: 'wrong', wanted, ...(slip ? { slip } : {}) }
}

export interface BalanceCheck {
  verdict: 'right' | 'wrong' | 'reduce' | 'unreadable'
  wanted: number[]
  off?: Tally
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

export function checkBalance(equation: string, given: string[]): BalanceCheck {
  const wanted = coefficientsOf(equation)
  const typed = wanted.map((_, i) => ((given[i] ?? '').trim() ? given[i].trim() : '1'))
  if (!typed.every((t) => /^[1-9]\d{0,3}$/.test(t))) return { verdict: 'unreadable', wanted }
  const numbers = typed.map(Number)
  const off = tally(readEquation(equation), numbers).find((t) => t.left !== t.right)
  if (off) return { verdict: 'wrong', wanted, off }
  return { verdict: numbers.reduce(gcd) > 1 ? 'reduce' : 'right', wanted }
}
