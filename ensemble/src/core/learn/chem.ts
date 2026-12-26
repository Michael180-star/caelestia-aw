export interface Formula {
  atoms: Record<string, number>
  charge: number
}

export interface Species extends Formula {
  text: string
  n: number | null
}

export interface Equation {
  left: Species[]
  right: Species[]
}

export interface Tally {
  what: string
  left: number
  right: number
}

export const MASSES: Record<string, number> = Object.fromEntries(
  `H 1.008 He 4.0026 Li 6.94 Be 9.0122 B 10.81 C 12.011 N 14.007 O 15.999 F 18.998 Ne 20.18 Na 22.99 Mg 24.305 Al 26.982 Si 28.085 P 30.974 S 32.06 Cl 35.45 Ar 39.95
  K 39.098 Ca 40.078 Sc 44.956 Ti 47.867 V 50.942 Cr 51.996 Mn 54.938 Fe 55.845 Co 58.933 Ni 58.693 Cu 63.546 Zn 65.38 Ga 69.723 Ge 72.63 As 74.922 Se 78.971 Br 79.904 Kr 83.798
  Rb 85.468 Sr 87.62 Y 88.906 Zr 91.224 Nb 92.906 Mo 95.95 Tc 97 Ru 101.07 Rh 102.91 Pd 106.42 Ag 107.87 Cd 112.41 In 114.82 Sn 118.71 Sb 121.76 Te 127.6 I 126.9 Xe 131.29
  Cs 132.91 Ba 137.33 La 138.91 Ce 140.12 Pr 140.91 Nd 144.24 Pm 145 Sm 150.36 Eu 151.96 Gd 157.25 Tb 158.93 Dy 162.5 Ho 164.93 Er 167.26 Tm 168.93 Yb 173.05 Lu 174.97
  Hf 178.49 Ta 180.95 W 183.84 Re 186.21 Os 190.23 Ir 192.22 Pt 195.08 Au 196.97 Hg 200.59 Tl 204.38 Pb 207.2 Bi 208.98 Po 209 At 210 Rn 222 Fr 223 Ra 226
  Ac 227 Th 232.04 Pa 231.04 U 238.03 Np 237 Pu 244 Am 243 Cm 247 Bk 247 Cf 251 Es 252 Fm 257 Md 258 No 259 Lr 262
  Rf 267 Db 268 Sg 269 Bh 270 Hs 269 Mt 278 Ds 281 Rg 282 Cn 285 Nh 286 Fl 289 Mc 290 Lv 293 Ts 294 Og 294`
    .split(/\s+/)
    .reduce<[string, number][]>((all, word, i, words) => (i % 2 ? all : [...all, [word, Number(words[i + 1])]]), []),
)

const SUBS = '₀₁₂₃₄₅₆₇₈₉'
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'

const plain = (text: string) =>
  text
    .replace(/^\s*\$+|\$+\s*$/g, '')
    .replace(/\\ce\s*\{(.*)\}/s, '$1')
    .replace(/[₀-₉]/g, (c) => String(SUBS.indexOf(c)))
    .replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, (run) => `^${[...run].map((c) => '0123456789+-'[SUPS.indexOf(c)]).join('')}`)
    .replace(/[−–]/g, '-')
    .replace(/[{}_]/g, '')
    .trim()

export const flat = (text: string): string => plain(text).replace(/[\s^]/g, '')

function add(into: Record<string, number>, atoms: Record<string, number>, times: number): void {
  for (const [el, n] of Object.entries(atoms)) into[el] = (into[el] ?? 0) + n * times
}

const OPEN = '(['
const CLOSE = ')]'

function count(text: string): Record<string, number> {
  const stack: { atoms: Record<string, number>; close: string }[] = [{ atoms: {}, close: '' }]
  let at = 0
  const times = () => {
    const digits = /^\d+/.exec(text.slice(at))?.[0] ?? ''
    at += digits.length
    return digits ? Number(digits) : 1
  }
  while (at < text.length) {
    const c = text[at]
    if (OPEN.includes(c)) {
      stack.push({ atoms: {}, close: CLOSE[OPEN.indexOf(c)] })
      at++
    } else if (CLOSE.includes(c)) {
      const group = stack.pop()!
      if (group.close !== c) throw new Error(`Eine Klammer passt nicht in „${text}“.`)
      at++
      add(stack.at(-1)!.atoms, group.atoms, times())
    } else {
      const el = /^[A-Z][a-z]?/.exec(text.slice(at))?.[0]
      if (!el) throw new Error(`„${text.slice(at)}“ gehört nicht in eine Formel.`)
      const symbol = el in MASSES ? el : ''
      if (!symbol) throw new Error(`„${el}“ in „${text}“ ist kein Element.`)
      at += el.length
      add(stack.at(-1)!.atoms, { [symbol]: 1 }, times())
    }
  }
  if (stack.length > 1) throw new Error(`Eine Klammer ist nicht geschlossen in „${text}“.`)
  return stack[0].atoms
}

const CHARGE = /(?:\^\s*(\d*)([+-])|\^\s*([+-])(\d+)|\s(\d+)([+-])|([+-]))$/

export function formulaOf(text: string): Formula {
  const whole = plain(text)
    .replace(/\s*[↑↓]$/, '')
    .replace(/\s*\((?:s|l|g|aq|fl|f)\)$/, '')
    .trim()
  if (!whole) throw new Error('Die Formel ist leer.')
  const m = CHARGE.exec(whole)
  const body = (m ? whole.slice(0, m.index) : whole).replace(/\s+/g, '')
  if (m?.[7] && /^[A-Z][a-z]?\d+$/.test(body)) throw new Error(`„${whole}“ ist nicht eindeutig. Schreib die Ladung mit ^, zum Beispiel ${body.replace(/\d+$/, '^$&')}${m[7]}.`)
  const sign = m?.[2] ?? m?.[3] ?? m?.[6] ?? m?.[7]
  const charge = sign ? Number(m?.[1] || m?.[4] || m?.[5] || 1) * (sign === '-' ? -1 : 1) : 0
  if (body === 'e' && charge === -1) return { atoms: {}, charge }
  const atoms: Record<string, number> = {}
  body.split(/[·*•∙.]/).forEach((part, i) => {
    const [, n, rest] = /^(\d*)(.*)$/.exec(part)!
    if (!rest || (n && !i)) throw new Error(`„${whole}“ ist keine Formel.`)
    add(atoms, count(rest), n ? Number(n) : 1)
  })
  return { atoms, charge }
}

export function isFormula(text: string): boolean {
  try {
    formulaOf(text)
    return true
  } catch {
    return false
  }
}

export function molarMass(text: string): number {
  return Object.entries(formulaOf(text).atoms).reduce((sum, [el, n]) => sum + MASSES[el] * n, 0)
}

export const ARROW = /\s*(?:<=>|<->|<-->|-+>|→|⇌|⟶|⇄|↔)(?:\[[^\]]*\]){0,2}\s*/

function species(text: string): Species {
  const [, n, formula] = /^(\d*)\s*(.*)$/s.exec(text.trim())!
  try {
    return { text: formula, n: n ? Number(n) : null, ...formulaOf(formula) }
  } catch (e) {
    throw new Error(`„${text.trim()}“: ${(e as Error).message}`)
  }
}

export function readEquation(text: string): Equation {
  const sides = text.replace(/^\s*\$+|\$+\s*$/g, '').replace(/\\ce\s*\{(.*)\}/s, '$1').split(ARROW)
  if (sides.length !== 2) throw new Error('In der Gleichung muss genau ein Pfeil stehen, zum Beispiel Fe + O2 -> Fe2O3.')
  const [left, right] = sides.map((side) => side.trim().split(/\s\+\s/).map(species))
  return { left, right }
}

const charged = (eq: Equation) => [...eq.left, ...eq.right].some((s) => s.charge)
const elements = (eq: Equation) => [...new Set([...eq.left, ...eq.right].flatMap((s) => Object.keys(s.atoms)))]

const abs = (n: bigint) => (n < 0n ? -n : n)
const gcd = (a: bigint, b: bigint): bigint => (b ? gcd(b, a % b) : abs(a))

export function balance(eq: Equation): number[] | null {
  const all = [...eq.left, ...eq.right]
  const side = (i: number) => (i < eq.left.length ? 1 : -1)
  const rows = [...elements(eq).map((el) => all.map((s, i) => BigInt((s.atoms[el] ?? 0) * side(i)))), all.map((s, i) => BigInt(s.charge * side(i)))]
  const pivots: number[] = []
  for (let col = 0; col < all.length; col++) {
    const at = rows.findIndex((row, r) => r >= pivots.length && row[col])
    if (at === -1) continue
    const top = pivots.length
    ;[rows[top], rows[at]] = [rows[at], rows[top]]
    rows.forEach((row, r) => {
      if (r === top || !row[col]) return
      const next = row.map((v, i) => v * rows[top][col] - rows[top][i] * row[col])
      const by = next.reduce(gcd, 0n) || 1n
      rows[r] = next.map((v) => v / by)
    })
    pivots.push(col)
  }
  const free = all.map((_, i) => i).filter((i) => !pivots.includes(i))
  if (free.length !== 1) return null
  const base = pivots.reduce((n, col, r) => (n / gcd(n, rows[r][col])) * abs(rows[r][col]), 1n)
  const found = all.map((_, i) => {
    const r = pivots.indexOf(i)
    return r === -1 ? base : (-rows[r][free[0]] * base) / rows[r][i]
  })
  const by = found.reduce(gcd, 0n)
  const out = found.map((v) => Number(v / by))
  return out.every((v) => v > 0) ? out : null
}

export function tally(eq: Equation, coefficients: number[]): Tally[] {
  const sum = (list: Species[], from: number, of: (s: Species) => number) => list.reduce((n, s, i) => n + of(s) * (coefficients[from + i] ?? 1), 0)
  const row = (what: string, of: (s: Species) => number): Tally => ({ what, left: sum(eq.left, 0, of), right: sum(eq.right, eq.left.length, of) })
  return [...elements(eq).map((el) => row(el, (s) => s.atoms[el] ?? 0)), ...(charged(eq) ? [row('charge', (s) => s.charge)] : [])]
}
