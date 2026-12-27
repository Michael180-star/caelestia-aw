import { molarMass } from './chem'

export type Values = Record<string, number | string>

const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
const supers = (text: string) => text.replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, (run) => `^${[...run].map((c) => '0123456789+-'[SUPS.indexOf(c)]).join('')}`)

const DIGITS = String.raw`(?:\d{1,3}(?:[.\s'  ]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?|[.,]\d+)`
const POWER = String.raw`(?:[eE]([+-]?\d+)|\s*[·*x×∙]\s*10\s*\^?\s*\(?([+-]?\d+)\)?)`
const NUMBER = new RegExp(`^([+-]?)(?:(${DIGITS})${POWER}?|10\\s*\\^\\s*\\(?([+-]?\\d+)\\)?)(?:\\s*/\\s*(${DIGITS}))?(?:\\s*[°%\\p{L}µΩ][^=]*)?$`, 'u')
const GROUPED = /^\d{1,3}(?:[.\s'  ]\d{3})+(?:,\d+)?$/

function digits(text: string): number {
  const grouped = GROUPED.test(text) && (/,/.test(text) || /[\s'  ]/.test(text) || (text.match(/\./g) ?? []).length > 1)
  return Number((grouped ? text.replace(/[.\s'  ]/g, '') : text).replace(',', '.'))
}

export function readNumber(text: string): number | null {
  const m = NUMBER.exec(supers(text.trim().replace(/[−–]/g, '-').replace(/\{,\}/g, ',')))
  if (!m) return null
  const [, sign, base, e, power, ten, below] = m
  const value = (base === undefined ? 1 : digits(base)) * 10 ** Number(e ?? power ?? ten ?? 0)
  const found = ((sign === '-' ? -1 : 1) * value) / (below === undefined ? 1 : digits(below))
  return Number.isFinite(found) ? found : null
}

export function readNumbers(text: string): number[] {
  const value = readNumber(text)
  if (value === null) return []
  const thousand = /^\s*[+−–-]?[1-9]\d{0,2}\.\d{3}(?!\d)/.test(text) && !/,/.test(text)
  return thousand ? [value, value * 1000] : [value]
}

const FUNCTIONS: Record<string, (...x: number[]) => number> = { ln: Math.log, log: Math.log10, lg: Math.log10, exp: Math.exp, sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max }
const CONSTANTS: Record<string, number> = { R: 8.314462618, F: 96485.33212, NA: 6.02214076e23, pi: Math.PI, π: Math.PI, e: Math.E }

type Token = { type: 'number'; value: number } | { type: 'name'; text: string; raw?: string } | { type: 'sign'; text: string }

const NAME = /^[\p{L}][\p{L}\p{N}_]*'*/u

function tokens(expression: string): Token[] {
  const text = supers(expression).replace(/[−–]/g, '-').replace(/[·×∙]/g, '*').replace(/[÷:]/g, '/').replace(/√/g, 'sqrt')
  const out: Token[] = []
  let at = 0
  while (at < text.length) {
    const rest = text.slice(at)
    const space = /^\s+/.exec(rest)
    const number = /^\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?/.exec(rest)
    const name = NAME.exec(rest)
    if (space) at += space[0].length
    else if (number) {
      out.push({ type: 'number', value: Number(number[0].replace(',', '.')) })
      at += number[0].length
    } else if (name) {
      at += name[0].length
      const open = name[0] === 'M' && /^\s*\(/.exec(text.slice(at))
      if (!open) {
        out.push({ type: 'name', text: name[0] })
        continue
      }
      const from = at + open[0].length
      let [end, depth] = [from, 1]
      while (end < text.length && (depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0)) end++
      if (depth) throw new Error('Eine Klammer ist nicht geschlossen.')
      out.push({ type: 'name', text: 'M', raw: text.slice(from, end).trim() })
      at = end + 1
    } else if ('+-*/^();,'.includes(rest[0])) {
      out.push({ type: 'sign', text: rest[0] })
      at++
    } else throw new Error(`„${rest[0]}“ gehört nicht in eine Formel.`)
  }
  return out
}

const own = <T>(record: Record<string, T>, key: string): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined)

export function evaluate(expression: string, values: Values): number {
  const list = tokens(expression)
  let at = 0
  const sign = () => {
    const t = list[at]
    return t?.type === 'sign' ? t.text : null
  }
  const take = (text: string) => sign() === text && !!++at

  function value(): number {
    const t = list[at++]
    if (!t) throw new Error('Am Ende der Formel fehlt etwas.')
    if (t.type === 'number') return t.value
    if (t.type === 'sign') {
      if (t.text !== '(') throw new Error(`Vor „${t.text}“ fehlt ein Wert.`)
      const x = sum()
      if (!take(')')) throw new Error('Eine Klammer ist nicht geschlossen.')
      return x
    }
    if (t.raw !== undefined) {
      const drawn = own(values, t.raw)
      return molarMass(typeof drawn === 'string' ? drawn : t.raw)
    }
    if (sign() === '(') {
      const fn = own(FUNCTIONS, t.text)
      if (!fn) throw new Error(`Die Funktion „${t.text}“ gibt es nicht. Möglich: ${Object.keys(FUNCTIONS).join(', ')}, M.`)
      at++
      const args = [sum()]
      while (take(';') || take(',')) args.push(sum())
      if (!take(')')) throw new Error('Eine Klammer ist nicht geschlossen.')
      return fn(...args)
    }
    const given = own(values, t.text) ?? own(CONSTANTS, t.text)
    if (given === undefined) throw new Error(`Der Wert „${t.text}“ ist nicht angegeben.`)
    if (typeof given === 'string') throw new Error(`„${t.text}“ ist keine Zahl.`)
    return given
  }

  function power(): number {
    if (take('-')) return -power()
    if (take('+')) return power()
    const base = value()
    return take('^') ? base ** power() : base
  }

  function product(): number {
    let x = power()
    for (;;) {
      if (take('*')) x *= power()
      else if (take('/')) x /= power()
      else return x
    }
  }

  function sum(): number {
    let x = product()
    for (;;) {
      if (take('+')) x += product()
      else if (take('-')) x -= product()
      else return x
    }
  }

  const out = sum()
  if (at < list.length) throw new Error(sign() ? `„${sign()}“ passt hier nicht.` : 'Zwischen zwei Werten fehlt ein Rechenzeichen.')
  return out
}

export function namesIn(expression: string): Set<string> {
  const list = tokens(expression)
  const names = list.flatMap((t, i) => {
    if (t.type !== 'name') return []
    if (t.raw !== undefined) return /^\p{Ll}[\p{L}\p{N}_]*$/u.test(t.raw) ? [t.raw] : []
    const next = list[i + 1]
    return next?.type === 'sign' && next.text === '(' ? [] : [t.text]
  })
  return new Set(names)
}

export interface Show {
  digits?: number
  point?: string
  tex?: boolean
}

export function showNumber(x: number, { digits = 4, point = ',', tex = false }: Show = {}): string {
  if (!Number.isFinite(x)) return '–'
  const minus = x < 0 ? (tex ? '-' : '−') : ''
  const size = Math.abs(x)
  const write = (n: number) => String(n).replace('.', tex && point === ',' ? '{,}' : point)
  const exact = Number(size.toPrecision(digits))
  if (!exact || (exact >= 1e-3 && exact < 1e6)) {
    const whole = Math.round(size)
    return minus + (exact >= 1000 && Math.abs(size - whole) < 1e-9 * size ? String(whole) : write(exact))
  }
  const [base, power] = exact.toExponential().split('e').map(Number)
  const ten = tex ? `10^{${power}}` : `10${[...String(power)].map((c) => SUPS['0123456789+-'.indexOf(c)]).join('')}`
  return minus + (base === 1 ? ten : `${write(base)} ${tex ? '\\cdot' : '·'} ${ten}`)
}
