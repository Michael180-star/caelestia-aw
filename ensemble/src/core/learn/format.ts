import { evaluate, namesIn, readNumber, showNumber, type Values } from './calc'
import { ARROW, balance, readEquation, tally } from './chem'
import type { Calc, Draft, Exercise, Kind, Level, Option, Problem } from './types'

export const KIND_NAMES: Record<Kind, string> = {
  card: 'Karte',
  choice: 'Wahl',
  gap: 'Lücke',
  pairs: 'Paare',
  sort: 'Sortieren',
  order: 'Reihenfolge',
  calc: 'Rechnen',
  balance: 'Gleichung',
  explain: 'Erklären',
}

const KINDS: Record<string, Kind> = {
  ...Object.fromEntries((Object.entries(KIND_NAMES) as [Kind, string][]).flatMap(([kind, name]) => [[kind, kind], [name.toLowerCase(), kind]])),
  karteikarte: 'card',
  auswahl: 'choice',
  luecke: 'gap',
  lückentext: 'gap',
  zuordnen: 'pairs',
  sortiere: 'sort',
  rechnung: 'calc',
  rechenaufgabe: 'calc',
  reaktionsgleichung: 'balance',
  equation: 'balance',
  erklaeren: 'explain',
  erkläre: 'explain',
}

const LEVEL_NAMES = ['leicht', 'mittel', 'schwer']
const LEVELS: Record<string, Level> = { leicht: 1, mittel: 2, schwer: 3, easy: 1, medium: 2, hard: 3 }

export const MAX_TASKS = 200
const MAX_TEXT = 2000
const MAX_FIGURE = 20_000
const NO_TOPIC = 'Allgemein'
const SAMPLES = 200

interface Line {
  n: number
  text: string
}

interface Block {
  line: number
  heading: string
  topic: string
  body: string[]
}

const HEADING = /^(#{1,3})\s+(.+?)\s*#*$/
const FENCE = /^\s*(```+|~~~+)\s*(\w*)\s*$/

const need = (ok: unknown, message: string): void => {
  if (!ok) throw new Error(message)
}

const outsideMath = (text: string, sep: string): string[] => {
  const parts = ['']
  let math = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && text[i - 1] !== '\\') math = !math
    if (!math && text.startsWith(sep, i)) {
      parts.push('')
      i += sep.length - 1
    } else parts[parts.length - 1] += text[i]
  }
  return parts.map((p) => p.trim())
}

const list = (text: string) => outsideMath(text, ';').filter(Boolean)
const join = (lines: string[]) => lines.join('\n').trim()
const same = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()
const twice = (items: string[]) => items.map(same).find((x, i, all) => all.indexOf(x) !== i)

const ITEM = {
  dash: /^\s*[-*•]\s+(.*)$/,
  plus: /^\s*\+\s+(.*)$/,
  number: /^\s*\d+[.)]\s+(.*)$/,
  equals: /^\s*=\s*(.*)$/,
  slip: /^\s*\?\s*(.+)$/,
}

function field(line: string, names: string): string | null {
  return new RegExp(`^\\s*\\**(?:${names})\\**\\s*:\\s*\\**\\s*(.*)$`, 'i').exec(line)?.[1].trim() ?? null
}

interface Common {
  rest: string[]
  why?: string
  source?: string
  hint?: string
  figure?: string
}

function common(body: string[]): Common {
  const out: Common = { rest: [] }
  const why: string[] = []
  for (let i = 0; i < body.length; i++) {
    const line = body[i]
    const fence = FENCE.exec(line)
    if (fence) {
      const end = body.findIndex((l, n) => n > i && l.trim().startsWith(fence[1]) && FENCE.exec(l)?.[2] === '')
      const inner = body.slice(i + 1, end === -1 ? body.length : end)
      if (/svg/i.test(fence[2]) || /^\s*<svg/.test(inner[0] ?? '')) out.figure = join(inner)
      else out.rest.push(...body.slice(i, end === -1 ? body.length : end + 1))
      i = end === -1 ? body.length : end
      continue
    }
    const source = field(line, 'Quelle|Source')
    const hint = field(line, 'Tipp|Hinweis|Hint')
    const told = /^\s*>\s?(.*)$/.exec(line)?.[1] ?? field(line, 'Erklärung|Explanation')
    if (source !== null) out.source = source
    else if (hint !== null) out.hint = hint
    else if (told !== null && told !== undefined) why.push(told)
    else if (!/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) out.rest.push(line)
  }
  if (join(why)) out.why = join(why)
  if (out.figure !== undefined) checkFigure(out.figure)
  return out
}

function checkFigure(svg: string): void {
  need(/^<svg[\s>][\s\S]*<\/svg>$/.test(svg), 'Die Zeichnung muss mit <svg …> anfangen und mit </svg> aufhören.')
  need(!/<\s*(?:script|foreignObject|image|iframe|use)\b|\son\w+\s*=|(?:href|src)\s*=|url\(\s*['"]?\s*(?!#)|<!/i.test(svg), 'Die Zeichnung darf keine Skripte, Bilder oder Links enthalten.')
  need(svg.length <= MAX_FIGURE, 'Die Zeichnung ist zu groß (höchstens 20 KB).')
}

function split(lines: string[], marker: RegExp): { ask: string; items: string[] } {
  const ask: string[] = []
  const items: string[] = []
  for (const line of lines) {
    const item = marker.exec(line)
    if (item) items.push(item[1].trim())
    else if (!items.length) ask.push(line)
    else if (line.trim()) items[items.length - 1] += ` ${line.trim()}`
  }
  return { ask: join(ask), items }
}

const pair = (item: string): [string, string] => {
  const [a, ...b] = outsideMath(item, '::')
  return [a, b.join(' :: ')]
}

export const GAP = /\[\[(.*?)\]\]/g
export const gapsOf = (ask: string): string[][] => [...ask.matchAll(GAP)].map((m) => m[1].split('|').map((a) => a.trim()).filter(Boolean))

const NAME = String.raw`[\p{L}][\p{L}\p{N}_]*'*`
const VALUE = new RegExp(`^\\s*(${NAME})\\s*=\\s*(.+)$`, 'u')
const NUM = String.raw`[-−+]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?`
const RANGE = new RegExp(`^(${NUM})\\s*(?:\\.\\.+|…|bis|to)\\s*(${NUM})\\s*(?:\\(?\\s*(?:schritt|step)?\\s*(${NUM})\\s*\\)?)?$`, 'i')

type Spread = { type: 'range'; from: number; step: number; count: number } | { type: 'list'; of: (number | string)[] } | { type: 'term' }

const plainNumber = (text: string): number | string => {
  if (/\p{L}/u.test(text.replace(/\d[eE][-+]?\d/g, ''))) return text
  try {
    return evaluate(text, {})
  } catch {
    return text
  }
}

function spread(spec: string): Spread {
  const range = RANGE.exec(spec.trim())
  if (range) {
    const [from, to] = [range[1], range[2]].map((t) => readNumber(t)!)
    const places = Math.max(...[range[1], range[2]].map((t) => /[.,](\d+)/.exec(t)?.[1].length ?? 0))
    const step = range[3] ? readNumber(range[3])! : 10 ** -places
    need(to > from && step > 0, `Der Bereich „${spec}“ ist leer.`)
    return { type: 'range', from, step, count: Math.floor((to - from) / step + 1e-9) + 1 }
  }
  const items = spec.split('|').map((x) => x.trim())
  return items.length > 1 ? { type: 'list', of: items.filter(Boolean).map(plainNumber) } : { type: 'term' }
}

const tidy = (x: number) => Number(x.toPrecision(10))

export function draw(ex: Pick<Calc, 'values'>, random: () => number): Values {
  const values: Values = {}
  for (const [name, spec] of ex.values) {
    const from = spread(spec)
    if (from.type === 'range') values[name] = tidy(from.from + Math.floor(random() * from.count) * from.step)
    else if (from.type === 'list') values[name] = from.of[Math.floor(random() * from.of.length)]
    else values[name] = evaluate(spec, values)
  }
  return values
}

export const solve = (ex: Pick<Calc, 'result'>, values: Values): number => evaluate(ex.result, values)

export function toleranceOf(ex: Pick<Calc, 'tolerance'>, wanted: number): number {
  const by = readNumber(ex.tolerance.replace('%', '')) ?? 2
  return ex.tolerance.includes('%') ? (Math.abs(wanted) * by) / 100 : by
}

function probeOf(ex: Pick<Calc, 'values' | 'probe'>): { values: Values; wanted: number; written: string } {
  const [, given, written] = /^(.*?)\s*(?:->|→|=>|⇒)\s*(.+)$/.exec(ex.probe) ?? []
  const wanted = written === undefined ? null : readNumber(written)
  if (wanted === null) throw new Error('Die Probe braucht alle Werte und das Ergebnis, zum Beispiel Probe: V = 25, c = 0,4 -> 0,1')
  const told = Object.fromEntries([...given.matchAll(new RegExp(`(${NAME})\\s*=\\s*(.*?)(?=\\s*[,;]\\s*${NAME}\\s*=|\\s*[,;]?\\s*$)`, 'gu'))].map((m) => [m[1], m[2]]))
  const values: Values = {}
  for (const [name, spec] of ex.values) {
    if (spread(spec).type === 'term') values[name] = evaluate(spec, values)
    else if (told[name]) values[name] = plainNumber(told[name])
    else throw new Error(`In der Probe fehlt der Wert für „${name}“.`)
  }
  return { values, wanted, written }
}

const places = (text: string) => /[.,](\d+)/.exec(text)?.[1].length ?? 0

const HOLE = /<([^<>\n]{1,80})>/g
const RESULT = /^(?:ergebnis|result)$/i
const inMath = (text: string, at: number) => (text.slice(0, at).match(/(?<!\\)\$/g) ?? []).length % 2 === 1

export function fill(text: string, values: Values, result: number, point = ','): string {
  return text.replace(HOLE, (whole, inner: string, at: number) => {
    const name = inner.trim()
    const tex = inMath(text, at)
    if (RESULT.test(name)) return showNumber(result, { point, tex })
    const value = Object.hasOwn(values, name) ? values[name] : undefined
    if (typeof value === 'string') return value
    if (value !== undefined) return showNumber(value, { digits: 6, point, tex })
    try {
      const names = namesIn(name)
      return names.size && [...names].some((n) => Object.hasOwn(values, n)) ? showNumber(evaluate(name, values), { point, tex }) : whole
    } catch {
      return whole
    }
  })
}

const random = (seed: number) => () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
  return seed / 4_294_967_296
}

function checkCalc(ex: Calc): void {
  const about = <T>(what: string, fn: () => T): T => {
    try {
      return fn()
    } catch (e) {
      throw new Error(`${what}: ${(e as Error).message}`)
    }
  }
  need(ex.values.length, 'Es fehlen die Werte, zum Beispiel V = 10..50 (5).')
  const known = new Set<string>()
  for (const [name, spec] of ex.values) {
    const kind = about(`Wert „${name}“`, () => spread(spec))
    if (kind.type === 'term') for (const n of about(`Wert „${name}“`, () => namesIn(spec))) if (!known.has(n)) about(`Wert „${name}“`, () => evaluate(n, {}))
    known.add(name)
  }
  const { values, wanted, written } = probeOf(ex)
  const found = about('Ergebnis', () => solve(ex, values))
  const off = Math.abs(found - wanted)
  if (!(off <= toleranceOf(ex, wanted) || off <= 0.5 * 10 ** -places(written) + 1e-9)) throw new Error(`Die Probe stimmt nicht: Du sagst ${written}, die Formel ergibt ${showNumber(found)}. Rechne nach, was falsch ist.`)
  for (const [formula] of ex.slips) about(`Fehlerhinweis „${formula}“`, () => evaluate(formula, values))
  for (const text of [ex.ask, ex.why ?? '', ex.hint ?? '', ...ex.steps, ...ex.slips.map(([, hint]) => hint)])
    for (const [whole, inner] of text.matchAll(HOLE))
      if (new RegExp(`^${NAME}$`, 'u').test(inner.trim()) && !known.has(inner.trim()) && !RESULT.test(inner.trim())) throw new Error(`Den Wert ${whole} gibt es nicht. Bekannt sind: ${[...known].join(', ')}, ergebnis.`)
  const shown = new Set([...ex.ask.matchAll(HOLE)].map((m) => m[1].trim()))
  const reaches = (name: string): boolean => shown.has(name) || ex.values.some(([other, spec]) => other !== name && spread(spec).type === 'term' && namesIn(spec).has(name) && reaches(other))
  for (const [name, spec] of ex.values) if (spread(spec).type !== 'term' && !reaches(name)) throw new Error(`Der Wert „${name}“ steht nicht in der Frage. Schreib dort <${name}>.`)
  const next = random(7)
  for (let i = 0; i < SAMPLES; i++) {
    const drawn = draw(ex, next)
    if (!Number.isFinite(solve(ex, drawn))) throw new Error(`Bei ${Object.entries(drawn).map(([k, v]) => `${k} = ${typeof v === 'number' ? showNumber(v) : v}`).join(', ')} kommt kein Ergebnis heraus. Ändere den Bereich.`)
  }
}

export function coefficientsOf(equation: string): number[] {
  const eq = readEquation(equation)
  return balance(eq) ?? [...eq.left, ...eq.right].map((s) => s.n ?? 1)
}

function readBalance(line: string): string {
  const eq = readEquation(line)
  const all = [...eq.left, ...eq.right]
  const bare = [eq.left, eq.right].map((side) => side.map((s) => s.text).join(' + ')).join(` ${/<=>|⇌/.test(line) ? '<=>' : '->'} `)
  if (balance(eq)) return bare
  const lonely = tally(eq, all.map(() => 1)).find((t) => t.what !== 'charge' && !t.left !== !t.right)
  if (lonely) throw new Error(`${lonely.what} kommt nur auf einer Seite vor.`)
  const told = tally(eq, all.map((s) => s.n ?? 1))
  if (all.some((s) => s.n) && told.every((t) => t.left === t.right)) return line.replace(/^\s*\$+|\$+\s*$/g, '').replace(/\\ce\s*\{(.*)\}/s, '$1').trim()
  throw new Error('Die Gleichung lässt sich nicht eindeutig ausgleichen. Prüf die Formeln. Gibt es mehrere Lösungen, schreib die richtigen Zahlen davor.')
}

type Base = Pick<Exercise, 'id' | 'topic' | 'ask'>

function parse(kind: Kind, rest: string[], base: Omit<Base, 'ask'>, extra: Omit<Common, 'rest'>): Exercise {
  const at = (marker: RegExp) => rest.findIndex((l) => marker.test(l))
  const answer = at(ITEM.equals)
  switch (kind) {
    case 'card': {
      need(answer !== -1, 'Die Antwort fehlt. Sie steht in einer Zeile mit = am Anfang.')
      const group = rest.map((l) => field(l, 'Gruppe|Group')).find((g) => g)
      const lines = rest.slice(answer).filter((l) => field(l, 'Gruppe|Group') === null)
      const text = join([ITEM.equals.exec(lines[0])![1], ...lines.slice(1)])
      need(text, 'Die Antwort nach dem = ist leer.')
      return { ...base, kind, ask: join(rest.slice(0, answer).filter((l) => field(l, 'Gruppe|Group') === null)), answer: text, ...(group ? { group } : {}), ...extra }
    }
    case 'choice': {
      const from = rest.findIndex((l) => ITEM.plus.test(l) || ITEM.dash.test(l))
      const options: Option[] = []
      for (const line of from === -1 ? [] : rest.slice(from)) {
        const [plus, dash] = [ITEM.plus.exec(line), ITEM.dash.exec(line)]
        if (plus || dash) {
          const box = /^\[( |x|X)\]\s*(.*)$/.exec(dash?.[1] ?? '')
          const [text, why] = pair(box ? box[2] : (plus ?? dash)![1])
          options.push({ text, right: box ? box[1] !== ' ' : !!plus, ...(why ? { why } : {}) })
        } else if (line.trim()) options[options.length - 1].text += ` ${line.trim()}`
      }
      need(options.some((o) => o.right), 'Es ist keine Antwort als richtig markiert. Richtige beginnen mit +, falsche mit -.')
      need(options.some((o) => !o.right), 'Es fehlt eine falsche Antwort. Falsche beginnen mit -.')
      need(options.length <= 8, 'Mehr als acht Antworten sind zu viel.')
      need(options.every((o) => o.text), 'Eine Antwort ist leer.')
      need(!twice(options.map((o) => o.text)), `Die Antwort „${twice(options.map((o) => o.text))}“ steht doppelt da.`)
      return { ...base, kind, ask: join(rest.slice(0, from)), options, ...extra }
    }
    case 'gap': {
      const wrong = rest.flatMap((l) => list(field(l, 'Falsch|Wrong') ?? ''))
      const ask = join(rest.filter((l) => field(l, 'Falsch|Wrong') === null))
      const gaps = gapsOf(ask)
      need(ask.includes('[['), 'Es fehlt eine Lücke. Sie steht in doppelten eckigen Klammern: [[Antwort|andere richtige]].')
      need(gaps.length && gaps.every((g) => g.length), 'Eine Lücke ist leer.')
      need([...ask.matchAll(GAP)].every((m) => !inMath(ask, m.index)), 'Eine Lücke darf nicht mitten in einer Formel stehen. Schließ das $ davor.')
      const clash = wrong.find((w) => gaps.flat().some((g) => same(g) === same(w)))
      need(!clash, `„${clash}“ steht bei Falsch, ist aber eine richtige Antwort.`)
      return { ...base, kind, ask, ...(wrong.length ? { wrong } : {}), ...extra }
    }
    case 'pairs': {
      const { ask, items } = split(rest, ITEM.dash)
      const pairs = items.map(pair)
      const open = pairs.find(([a, b]) => !a || !b)
      need(!open, `Bei „${open?.[0] || open?.[1]}“ fehlt die zweite Seite. Trenn sie mit ::`)
      need(pairs.length >= 3 && pairs.length <= 8, 'Es müssen drei bis acht Paare sein.')
      const double = twice(pairs.map(([a]) => a)) ?? twice(pairs.map(([, b]) => b))
      need(!double, `„${double}“ kommt doppelt vor, dann ist das Paar nicht eindeutig.`)
      return { ...base, kind, ask, pairs, ...extra }
    }
    case 'sort': {
      const { ask, items } = split(rest, ITEM.dash)
      const groups = items.map(pair).map(([name, all]) => ({ name, items: list(all) }))
      need(groups.length >= 2 && groups.length <= 4, 'Es müssen zwei bis vier Gruppen sein, jede als - Name :: eins; zwei.')
      need(groups.every((g) => g.name && g.items.length), 'Eine Gruppe ist leer.')
      const double = twice(groups.flatMap((g) => g.items))
      need(!double, `„${double}“ kommt doppelt vor.`)
      return { ...base, kind, ask, groups, ...extra }
    }
    case 'order': {
      const { ask, items } = split(rest, ITEM.number)
      need(items.length >= 3 && items.length <= 8, 'Es müssen drei bis acht Schritte sein, in der richtigen Reihenfolge und mit 1. 2. 3. davor.')
      need(!twice(items), `„${twice(items)}“ kommt doppelt vor.`)
      return { ...base, kind, ask, steps: items, ...extra }
    }
    case 'balance': {
      const line = rest.findIndex((l) => ARROW.test(l))
      need(line !== -1, 'Es fehlt die Gleichung mit einem Pfeil, zum Beispiel Fe + O2 -> Fe2O3.')
      return { ...base, kind, ask: join(rest.filter((_, i) => i !== line)), equation: readBalance(rest[line]), ...extra }
    }
    case 'explain': {
      const { ask, items } = split(answer === -1 ? rest : rest.slice(0, answer), ITEM.dash)
      const after = answer === -1 ? { ask: '', items: [] } : split(rest.slice(answer + 1), ITEM.dash)
      const points = [...items, ...after.items]
      const model = answer === -1 ? '' : join([ITEM.equals.exec(rest[answer])![1], after.ask])
      need(points.length, 'Es fehlen die Stichpunkte, die in der Antwort vorkommen müssen. Jeder Stichpunkt beginnt mit -.')
      return { ...base, kind, ask, points, ...(model ? { answer: model } : {}), ...extra }
    }
    case 'calc': {
      const from = rest.findIndex((l) => VALUE.test(l) || ITEM.equals.test(l) || ITEM.number.test(l) || ITEM.slip.test(l) || field(l, 'Probe|Check') !== null)
      const ex: Calc = { ...base, kind, ask: join(from === -1 ? rest : rest.slice(0, from)), values: [], result: '', tolerance: '2 %', steps: [], slips: [], probe: '', ...extra }
      for (const line of from === -1 ? [] : rest.slice(from)) {
        const probe = field(line, 'Probe|Check')
        const [equals, step, slip] = [ITEM.equals.exec(line), ITEM.number.exec(line), ITEM.slip.exec(line)]
        if (probe !== null) ex.probe = probe
        else if (equals) {
          const [unit, tolerance] = [/\[([^\]]+)\]/.exec(equals[1]), /(?:±|\+\/-)\s*([\d.,]+\s*%?)/.exec(equals[1])]
          ex.result = equals[1].replace(unit?.[0] ?? '', '').replace(tolerance?.[0] ?? '', '').trim()
          if (unit) ex.unit = unit[1].trim()
          if (tolerance) ex.tolerance = tolerance[1].trim()
        } else if (step) ex.steps.push(step[1].trim())
        else if (slip) ex.slips.push(pair(slip[1]))
        else if (VALUE.test(line)) for (const part of line.split(new RegExp(`;\\s*(?=${NAME}\\s*=)`, 'u'))) ex.values.push(VALUE.exec(part)!.slice(1, 3).map((x) => x.trim()) as [string, string])
        else if (line.trim() && ex.steps.length) ex.steps[ex.steps.length - 1] += ` ${line.trim()}`
      }
      need(ex.result, 'Das Ergebnis fehlt. Es steht in einer Zeile mit = am Anfang, zum Beispiel = c * V [mol].')
      need(ex.probe, 'Die Probe fehlt, zum Beispiel Probe: V = 25, c = 0,4 -> 10')
      need(ex.slips.every(([, hint]) => hint), 'Bei einem Fehlerhinweis fehlt der Text nach ::')
      checkCalc(ex)
      return ex
    }
  }
}

const SKIP = new Set(['id', 'topic', 'kind', 'figure', 'equation', 'result', 'probe', 'tolerance', 'values', 'group'])
const strings = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [])

export function openMath(text: string): string | null {
  const parts = text.replace(/\\\$/g, '').split('$')
  if (parts.length % 2 === 0) return 'Ein $ ist nicht geschlossen.'
  const uneven = parts.filter((_, i) => i % 2).find((math) => {
    const bare = math.replace(/\\[{}]/g, '')
    return (bare.match(/\{/g) ?? []).length !== (bare.match(/\}/g) ?? []).length
  })
  return uneven === undefined ? null : `In der Formel $${uneven}$ fehlt eine geschweifte Klammer.`
}

function readTask(block: Block): Exercise {
  const words = block.heading.toLowerCase().match(/\p{L}+/gu) ?? []
  const kind = words.map((w) => (Object.hasOwn(KINDS, w) ? KINDS[w] : null)).find(Boolean)
  if (!kind) throw new Error(`Diese Art gibt es nicht. Möglich sind: ${Object.values(KIND_NAMES).join(', ')}.`)
  const level = words.map((w) => (Object.hasOwn(LEVELS, w) ? LEVELS[w] : null)).find(Boolean)
  const id = /#([0-9a-z]{4})\b/.exec(block.heading)?.[1] ?? ''
  const { rest, ...extra } = common(block.body)
  const ex = parse(kind, rest, { id, topic: block.topic }, { ...extra })
  if (level) ex.level = level
  need(ex.ask || kind === 'balance', 'Die Frage fehlt.')
  for (const text of strings(Object.fromEntries(Object.entries(ex).filter(([key]) => !SKIP.has(key))))) {
    const open = openMath(text)
    if (open) throw new Error(open)
    need(text.length <= MAX_TEXT, `Der Text „${text.slice(0, 40)}…“ ist zu lang (höchstens ${MAX_TEXT} Zeichen).`)
  }
  return ex
}

const nameOf = (block: Block) => {
  const word = (block.heading.match(/\p{L}+/gu) ?? []).find((w) => Object.hasOwn(KINDS, w.toLowerCase()))
  return word ? KIND_NAMES[KINDS[word.toLowerCase()]] : block.heading.replace(/#[0-9a-z]{4}\b/, '').trim()
}

function unwrap(text: string): Line[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map((t, i) => ({ n: i + 1, text: t }))
  const title = lines.findIndex((l) => /^#\s+\S/.test(l.text))
  if (title === -1) return lines
  const before = lines.slice(0, title).findLastIndex((l) => l.text.trim())
  const wrapped = before !== -1 && FENCE.test(lines[before].text)
  const end = wrapped ? lines.findLastIndex((l) => FENCE.exec(l.text)?.[2] === '') : lines.length
  return lines.slice(title, end > title ? end : lines.length)
}

const content = (ex: Exercise): string => {
  const { id: _id, topic: _topic, level: _level, ...rest } = ex
  return ex.kind === 'calc' || ex.kind === 'gap' ? `${ex.kind}|${same(ex.ask)}` : same(JSON.stringify(rest))
}

export function readSet(text: string): { set: Draft; problems: Problem[] } {
  const set: Draft = { subject: '', title: '', sources: [], sheet: '', tasks: [] }
  const problems: Problem[] = []
  const blocks: Block[] = []
  const sheet: string[] = []
  let topic = NO_TOPIC
  let where: 'head' | 'sheet' | 'tasks' = 'head'
  let block: Block | null = null
  let fence = ''
  for (const { n, text: line } of unwrap(text)) {
    const mark = FENCE.exec(line)
    if (mark) fence = fence ? (mark[2] === '' && mark[1].startsWith(fence) ? '' : fence) : mark[1]
    const heading = fence || mark ? null : HEADING.exec(line)
    const depth = heading?.[1].length ?? 0
    if (heading && depth === 1 && !set.title) set.title = heading[2].trim()
    else if (heading && depth <= 2) {
      where = /^(?:merkblatt|spickzettel|zusammenfassung|cheat ?sheet|summary)\b/i.test(heading[2]) ? 'sheet' : 'tasks'
      if (where === 'tasks') topic = heading[2].trim()
      block = null
    } else if (heading && where !== 'sheet') {
      block = { line: n, heading: heading[2], topic, body: [] }
      blocks.push(block)
    } else if (block) block.body.push(line)
    else if (where === 'sheet') sheet.push(line)
    else if (where === 'head') {
      const subject = field(line, 'Fach|Subject')
      const sources = field(line, 'Quellen?|Sources?')
      if (subject) set.subject = subject
      if (sources) set.sources = sources.split(';').map((s) => s.trim()).filter(Boolean)
    }
  }
  set.sheet = join(sheet)
  const seen = new Set<string>()
  blocks.forEach((b, i) => {
    const fail = (message: string) => problems.push({ line: b.line, n: i + 1, kind: nameOf(b), text: message })
    try {
      if (set.tasks.length >= MAX_TASKS) throw new Error(`Mehr als ${MAX_TASKS} Aufgaben passen nicht in ein Lernset. Mach ein zweites Thema daraus.`)
      const ex = readTask(b)
      if (seen.has(content(ex))) throw new Error('Diese Aufgabe kommt doppelt vor.')
      seen.add(content(ex))
      set.tasks.push(ex)
    } catch (e) {
      fail((e as Error).message)
    }
  })
  const whole = (message: string) => problems.push({ line: 1, n: null, kind: '', text: message })
  if (!set.title) whole('Die erste Zeile muss der Titel sein: # Titel')
  if (!set.subject) whole('Unter dem Titel fehlt die Zeile Fach: …')
  if (!blocks.length) whole('Es ist keine Aufgabe darin. Jede beginnt mit ### und ihrer Art, zum Beispiel ### Karte.')
  const math = openMath(set.sheet)
  if (math) whole(`Merkblatt: ${math}`)
  return { set, problems: problems.sort((a, b) => (a.n ?? 0) - (b.n ?? 0)) }
}

function linesOf(ex: Exercise): string[] {
  const both = (a: string, b: string | undefined) => (b ? `${a} :: ${b}` : a)
  switch (ex.kind) {
    case 'card':
      return [`= ${ex.answer}`, ...(ex.group ? [`Gruppe: ${ex.group}`] : [])]
    case 'choice':
      return ex.options.map((o) => `${o.right ? '+' : '-'} ${both(o.text, o.why)}`)
    case 'gap':
      return ex.wrong ? [`Falsch: ${ex.wrong.join('; ')}`] : []
    case 'pairs':
      return ex.pairs.map(([a, b]) => `- ${both(a, b)}`)
    case 'sort':
      return ex.groups.map((g) => `- ${g.name} :: ${g.items.join('; ')}`)
    case 'order':
      return ex.steps.map((s, i) => `${i + 1}. ${s}`)
    case 'balance':
      return [ex.equation]
    case 'explain':
      return [...ex.points.map((p) => `- ${p}`), ...(ex.answer ? [`= ${ex.answer}`] : [])]
    case 'calc':
      return [
        ...ex.values.map(([name, spec]) => `${name} = ${spec}`),
        `= ${ex.result}${ex.unit ? ` [${ex.unit}]` : ''} ± ${ex.tolerance}`,
        ...ex.steps.map((s, i) => `${i + 1}. ${s}`),
        ...ex.slips.map(([formula, hint]) => `? ${formula} :: ${hint}`),
        `Probe: ${ex.probe}`,
      ]
  }
}

export function printExercise(ex: Exercise): string {
  return [
    `### ${[KIND_NAMES[ex.kind], ex.level && LEVEL_NAMES[ex.level - 1], ex.id && `#${ex.id}`].filter(Boolean).join(' ')}`,
    ex.ask,
    ...(ex.figure ? ['```svg', ex.figure, '```'] : []),
    ...linesOf(ex),
    ...(ex.why ? ex.why.split('\n').map((l) => `> ${l}`.trimEnd()) : []),
    ex.hint && `Tipp: ${ex.hint}`,
    ex.source && `Quelle: ${ex.source}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function printSet(set: Draft): string {
  const parts = [`# ${set.title}\nFach: ${set.subject}${set.sources.length ? `\nQuellen: ${set.sources.join('; ')}` : ''}`]
  if (set.sheet) parts.push(`## Merkblatt\n\n${set.sheet}`)
  set.tasks.forEach((ex, i) => {
    if (ex.topic !== set.tasks[i - 1]?.topic) parts.push(`## ${ex.topic}`)
    parts.push(printExercise(ex))
  })
  return `${parts.join('\n\n')}\n`
}

export function readExercise(text: string, topic: string): { task: Exercise; problem: null } | { task: null; problem: string } {
  const { set, problems } = readSet(`# x\nFach: x\n\n## ${topic || NO_TOPIC}\n\n${text.trim()}`)
  if (problems.length) return { task: null, problem: problems[0].text }
  return set.tasks.length === 1 ? { task: set.tasks[0], problem: null } : { task: null, problem: 'Hier geht nur eine Aufgabe auf einmal.' }
}
