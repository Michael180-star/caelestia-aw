export type Style = 'bold' | 'italic' | 'code'
export type Part = ({ text: string } | { tex: string; block: boolean }) & { style?: Style }

export const INLINE = '\uE000'
export const DISPLAY = '\uE001'

interface Range {
  from: number
  to: number
  tex: string
  block: boolean
}

export const hasMath = (text: string): boolean => /\$|\\ce\{|\\[([]/.test(text)

function closing(text: string, from: number): number {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && !--depth) return i
  }
  return -1
}

function dollar(text: string, from: number, sure: boolean): number {
  if (!sure && /\s/.test(text[from] ?? ' ')) return -1
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text.startsWith('\n\n', i)) return -1
    else if (text[i] === '$') return i > from && (sure || (!/\s/.test(text[i - 1]) && !/\d/.test(text[i + 1] ?? ''))) ? i : -1
  }
  return -1
}

function scan(text: string, sure: boolean): Range[] {
  const found: Range[] = []
  const take = (from: number, open: number, end: number, close: number, block: boolean) => {
    if (end === -1) return false
    found.push({ from, to: end + close, tex: text.slice(from + open, end).trim(), block })
    return true
  }
  for (let i = 0; i < text.length; i++) {
    const at = i
    const ok =
      text.startsWith('$$', i) ? take(at, 2, text.indexOf('$$', i + 2), 2, true)
      : text[i] === '$' ? take(at, 1, dollar(text, i + 1, sure), 1, false)
      : text.startsWith('\\(', i) ? take(at, 2, text.indexOf('\\)', i + 2), 2, false)
      : text.startsWith('\\[', i) ? take(at, 2, text.indexOf('\\]', i + 2), 2, true)
      : text.startsWith('\\ce{', i) ? take(at, 0, closing(text, i + 3) + 1 || -1, 0, false)
      : false
    if (ok) i = found.at(-1)!.to - 1
    else if (text[i] === '\\') i++
  }
  return found
}

export function splitMath(text: string, sure = false): Part[] {
  const parts: Part[] = []
  let at = 0
  const words = (to: number) => {
    const plain = text.slice(at, to).replace(/\\\$/g, '$')
    if (plain) parts.push({ text: plain })
  }
  for (const { from, to, tex, block } of scan(text, sure)) {
    words(from)
    parts.push({ tex, block })
    at = to
  }
  words(text.length)
  return parts
}

export const tidyTex = (tex: string): string => tex.replace(/\\ce\{(?:[^{}]|\{[^{}]*\})*\}|(\d),(?=\d)/g, (whole, digit?: string) => (digit === undefined ? whole : `${digit}{,}`))

const CODE = /((?<!`)(`+)(?!`)[\s\S]*?(?<!`)\2(?!`))/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

function hidden(text: string, { from, tex, block }: Range): string {
  const row = /^\s*\|/.test(text.slice(text.lastIndexOf('\n', from) + 1))
  const line = tex.replace(/\s*\n\s*/g, ' ')
  const safe = row ? line.replace(/\\?\|/g, (bar) => (bar === '|' ? '\\vert ' : '\\Vert ')) : line
  const ticks = '`'.repeat(Math.max(0, ...(safe.match(/`+/g) ?? []).map((run) => run.length)) + 1)
  return `${ticks}${block ? DISPLAY : INLINE}${safe}${ticks}`
}

const outsideCode = (text: string, sure: boolean): string =>
  text
    .split(CODE)
    .map((part, i) => {
      if (i % 3 === 2) return ''
      if (i % 3 === 1) return part
      let at = 0
      const out = scan(part, sure).map((range) => {
        const before = part.slice(at, range.from)
        at = range.to
        return before + hidden(part, range)
      })
      return out.join('') + part.slice(at)
    })
    .join('')

export function mathToCode(text: string, sure = false): string {
  const out: string[] = []
  let plain: string[] = []
  let fence = ''
  const flush = () => {
    if (plain.length) out.push(outsideCode(plain.join('\n'), sure))
    plain = []
  }
  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line)?.[1] ?? ''
    if (fence) {
      out.push(line)
      if (mark.startsWith(fence) && line.trim() === mark) fence = ''
    } else if (mark) {
      flush()
      fence = mark
      out.push(line)
    } else plain.push(line)
  }
  flush()
  return out.join('\n')
}

const STYLED = /\*\*(.+?)\*\*|(?<![\p{L}\p{N}*])\*(?![\s*])([^*]+?)(?<!\s)\*(?![\p{L}\p{N}*])|`([^`]+)`/gu
const HOLD = /\uE002(\d+)\uE002/

export function inlineParts(text: string): Part[] {
  const formulas: Part[] = []
  const held = splitMath(text, true)
    .map((part) => ('text' in part ? part.text : `\uE002${formulas.push(part) - 1}\uE002`))
    .join('')
  const parts: Part[] = []
  const add = (piece: string, style?: Style) => {
    const more = style ? { style } : {}
    piece.split(HOLD).forEach((x, i) => {
      if (i % 2) parts.push({ ...formulas[Number(x)], ...more })
      else if (x) parts.push({ text: style === 'code' ? x : x.replace(/\\([*`_\\])/g, '$1'), ...more })
    })
  }
  let at = 0
  for (const m of held.matchAll(STYLED)) {
    add(held.slice(at, m.index))
    add(m[1] ?? m[2] ?? m[3], m[1] ? 'bold' : m[2] ? 'italic' : 'code')
    at = m.index + m[0].length
  }
  add(held.slice(at))
  return parts
}

export function unstyled(text: string): string {
  return inlineParts(text)
    .map((part) => ('text' in part ? part.text : part.block ? '$$' + part.tex + '$$' : '$' + part.tex + '$'))
    .join('')
}

const SHORT = 40
export const isShort = (part?: Part): boolean => !!part && 'tex' in part && !part.block && part.tex.length <= SHORT

export function keepTogether(parts: Part[]): Part[][] {
  const groups: Part[][] = []
  let open = false
  const join = (part: Part) => {
    if (open) groups.at(-1)!.push(part)
    else groups.push([part])
  }
  parts.forEach((part, i) => {
    if (isShort(part)) {
      join(part)
      open = true
      return
    }
    if ('tex' in part || part.style) {
      open = false
      return join(part)
    }
    const head = open ? (/^\S{0,12}/.exec(part.text)?.[0] ?? '') : ''
    if (head) join({ text: head })
    const text = part.text.slice(head.length)
    if (!text) return
    open = false
    const tail = isShort(parts[i + 1]) ? (/\S{0,12}$/.exec(text)?.[0] ?? '') : ''
    const middle = text.slice(0, text.length - tail.length)
    if (middle) join({ text: middle })
    if (tail) join({ text: tail })
    open = !!tail
  })
  return groups
}

const SIGNS: Record<string, string> = { cdot: '·', times: '×', approx: '≈', le: '≤', leq: '≤', ge: '≥', geq: '≥', to: '→', rightarrow: '→', Delta: 'Δ', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', mu: 'µ', pi: 'π', theta: 'θ', eta: 'η', rho: 'ρ', infty: '∞', pm: '±', quad: ' ', circ: '°' }

export const spoken = (tex: string): string =>
  tex
    .replace(/\{,\}/g, ',')
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\(?:ce|mathrm|text|mathbf|operatorname)\s*(?=\{)/g, '')
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => SIGNS[name] ?? name)
    .replace(/[{}\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
