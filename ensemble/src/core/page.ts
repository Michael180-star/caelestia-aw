export interface Page {
  title: string
  text: string
}

export interface PageLink {
  text: string
  url: string
}

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g
const RAW = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'canvas', 'select', 'textarea', 'title', 'button'])
const FRAME = new Set(['nav', 'footer', 'aside', 'header', 'dialog'])
const MAIN = new Set(['main', 'article'])
const WIDE = new Set(['p', 'table', 'blockquote', 'figure', 'ul', 'ol', 'dl', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const LINE = new Set(['div', 'section', 'article', 'main', 'tr', 'li', 'dt', 'dd', 'br', 'hr', 'figcaption', 'caption', 'header', 'footer', 'form', 'fieldset', 'details', 'summary', 'address', 'tbody', 'thead'])
const ENOUGH = 400
const PIECE = 12_000

const NAMED = new Map(
  (
    'amp & lt < gt > quot " apos \' auml ä ouml ö uuml ü Auml Ä Ouml Ö Uuml Ü szlig ß eacute é egrave è ecirc ê agrave à aacute á acirc â ccedil ç iacute í icirc î ntilde ñ oacute ó ocirc ô uacute ú ' +
    'ndash – mdash — hellip … bdquo „ ldquo “ rdquo ” lsquo ‘ rsquo ’ sbquo ‚ laquo « raquo » euro € copy © reg ® trade ™ deg ° middot · bull • sect § para ¶ frac12 ½ sup2 ² sup3 ³ micro µ times × minus − plusmn ± ' +
    'rarr → larr ← harr ↔ rArr ⇒ le ≤ ge ≥ ne ≠ asymp ≈ infin ∞ radic √ sum ∑ alpha α beta β gamma γ delta δ Delta Δ epsilon ε lambda λ mu μ nu ν pi π rho ρ sigma σ tau τ phi φ omega ω Omega Ω'
  )
    .split(' ')
    .flatMap((name, i, all) => (i % 2 ? [] : [[name, all[i + 1]] as const])),
)
for (const name of ['nbsp', 'ensp', 'emsp', 'thinsp']) NAMED.set(name, ' ')
for (const name of ['shy', 'zwnj', 'zwj']) NAMED.set(name, '')

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[A-Za-z][A-Za-z0-9]*);?/gi, (all, code: string) => {
    if (code[0] !== '#') return NAMED.get(code) ?? all
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
  })
}

const flat = (text: string) => decode(text).replace(/[\s\u00a0]+/g, ' ')

class Writer {
  private done: string[] = []
  private line = ''
  private gap = 0
  private prefix = ''

  add(text: string) {
    if (!text.trim() && (!this.line || this.gap)) return
    if (this.gap) this.flush()
    if (!this.line) this.line = this.prefix
    if (this.line === this.prefix) text = text.trimStart()
    this.prefix = ''
    this.line += this.line.endsWith(' ') ? text.trimStart() : text
  }

  flush() {
    if (this.line.trim()) this.done.push(this.line.trimEnd())
    if (this.gap > 1 && this.done.length && this.done.at(-1) !== '') this.done.push('')
    this.line = ''
    this.gap = 0
  }

  rest(lines: number) {
    this.gap = Math.max(this.gap, lines)
  }

  start(prefix: string) {
    this.prefix = prefix
  }

  get length() {
    return this.gap ? 0 : this.line.length
  }

  code(text: string) {
    this.rest(2)
    this.flush()
    this.done.push('```', ...text.replace(/^\n|\s+$/g, '').split('\n'), '```')
    this.rest(2)
  }

  end(): string {
    this.flush()
    return this.done.join('\n').trim()
  }
}

function walk(html: string, only: boolean, frames: boolean): string {
  const out = new Writer()
  const lists: { ordered: boolean; n: number }[] = []
  const hidden: string[] = []
  let main = 0
  let cell = 0
  const token = new RegExp(TOKEN)
  const rest = (lines: number) => (cell && out.length < 200 ? out.add(' ') : out.rest(lists.length ? 1 : lines))
  for (let m = token.exec(html); m; m = token.exec(html)) {
    const [whole, slash, tag = ''] = m
    const name = tag.toLowerCase()
    const show = !hidden.length && (!only || main > 0)
    if (!name) {
      if (show && !/^<[!?]/.test(whole)) out.add(flat(whole))
      continue
    }
    const open = !slash
    if (open && (RAW.has(name) || name === 'pre')) {
      if (whole.endsWith('/>')) continue
      const close = new RegExp(`</${name}\\s*>`, 'gi')
      close.lastIndex = token.lastIndex
      const end = close.exec(html)
      if (name === 'pre' && show) out.code(decode(html.slice(token.lastIndex, end?.index ?? html.length).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')))
      token.lastIndex = end ? close.lastIndex : html.length
      continue
    }
    if (MAIN.has(name)) main = Math.max(0, main + (open ? 1 : -1))
    if (frames && FRAME.has(name)) {
      if (open && !(name === 'header' && main)) hidden.push(name)
      else if (!open && hidden.includes(name)) hidden.length = hidden.lastIndexOf(name)
      continue
    }
    if (!show) continue
    if (name === 'td' || name === 'th') {
      if (open && out.length) out.add(' | ')
      cell = Math.max(0, cell + (open ? 1 : -1))
      continue
    }
    if (name === 'tr' || name === 'table') cell = 0
    if (name === 'ul' || name === 'ol') {
      rest(2)
      if (open) lists.push({ ordered: name === 'ol', n: 0 })
      else lists.pop()
    }
    if (WIDE.has(name)) rest(2)
    else if (LINE.has(name)) rest(1)
    if (open && name === 'li') {
      const list = lists.at(-1)
      out.start(`${'  '.repeat(Math.max(0, lists.length - 1))}${list?.ordered ? `${++list.n}. ` : '- '}`)
    } else if (open && /^h[1-6]$/.test(name)) out.start(`${'#'.repeat(Number(name[1]))} `)
  }
  return out.end()
}

export function readable(html: string): Page {
  const title = flat(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim()
  const framed = walk(html, false, true)
  const all = framed.length < ENOUGH / 2 ? walk(html, false, false) : framed
  const main = walk(html, true, true)
  return { title, text: main && (main.length >= ENOUGH || main.length * 2 >= framed.length) ? main : framed.length >= ENOUGH / 2 || framed.length * 2 >= all.length ? framed : all }
}

export function pageText(html: string, url: string, from: number): string {
  const { title, text } = readable(html)
  return piece(text, [from ? '' : title, url], from)
}

export function piece(text: string, head: string[], from: number): string {
  const start = Math.min(Math.max(0, from), text.length)
  const gap = start + PIECE < text.length ? text.slice(start, start + PIECE).search(/\s\S*$/) : -1
  const end = start + PIECE >= text.length ? text.length : start + (gap > PIECE / 2 ? gap : PIECE)
  const more = end < text.length ? `\n\n(Zeichen ${start} bis ${end} von ${text.length}. Weiter ab Zeichen ${end}.)` : ''
  return `${head.filter(Boolean).join('\n')}\n\n${text.slice(start, end).trim() || '(kein Text gefunden)'}${more}`
}

export function pageLinks(html: string, base: string): PageLink[] {
  const found = new Map<string, string>()
  for (const [, attrs, inner] of html.matchAll(/<a\s((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs)
    const text = flat(inner.replace(/<[^>]*>/g, ' ')).trim()
    const target = decode((href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim())
    if (!text || !target || target.startsWith('#') || !URL.canParse(target, base)) continue
    const url = new URL(target, base)
    if (/^https?:$/.test(url.protocol) && !found.has(url.href)) found.set(url.href, text)
  }
  return [...found].map(([url, text]) => ({ text, url }))
}

function letters(raw: Uint8Array, type: string): string {
  const named = /charset=["']?([\w-]+)/i.exec(type) ?? /charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(raw.subarray(0, 2048)))
  try {
    return new TextDecoder(named?.[1] ?? 'utf-8').decode(raw)
  } catch {
    return new TextDecoder().decode(raw)
  }
}

export function pageAnswer(raw: Uint8Array, type: string, url: string, part: string): string | null {
  const isPage = !type || /html/i.test(type)
  if (!isPage && !/^text\/|json|xml|javascript|csv|yaml/i.test(type)) return null
  const text = letters(raw, type)
  if (part === 'links') return pageLinks(text, url).map((l) => `${l.text}: ${l.url}`).join('\n') || 'Keine Links gefunden.'
  const from = Number(part) || 0
  return isPage ? pageText(text, url, from) : piece(text, [url], from)
}

export function fileEnding(type: string, url: string): string {
  return /\.[a-z0-9]{1,5}$/i.exec(new URL(url).pathname)?.[0] ?? `.${/\/([a-z0-9]+)/i.exec(type)?.[1] ?? 'bin'}`
}
