import { strFromU8, unzipSync } from 'fflate'

interface Node {
  name: string
  attrs: Record<string, string>
  kids: Node[]
  text: string
}

interface Relation {
  type: string
  target: string
}

interface Run {
  text: string
  shift: number
}

type Parts = Record<string, Uint8Array>

const MAX_PART = 24 * 1024 * 1024
const MAX_TEXT = 200_000
const MAX_ROWS = 400
const MAX_COLUMNS = 30
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const FURNITURE = new Set(['sldNum', 'dt', 'ftr', 'hdr'])

const decode = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (SIGNS[name!] ?? all)))

function parse(xml: string, bare = false): Node {
  const root: Node = { name: '', attrs: {}, kids: [], text: '' }
  const open = [root]
  for (const [, raw, close, name, attrs, self, text] of xml.matchAll(TOKEN)) {
    const top = open.at(-1)!
    if (!name) top.text += raw ?? decode(text ?? '')
    else if (!close) {
      const node: Node = { name: bare ? name.replace(/^\w+:/, '') : name, attrs: Object.fromEntries([...attrs.matchAll(ATTRIBUTE)].map(([, key, a, b]) => [key, decode(a ?? b)])), kids: [], text: '' }
      top.kids.push(node)
      if (!self) open.push(node)
    } else if (open.length > 1) open.pop()
  }
  return root
}

const kid = (node: Node | undefined, name: string) => node?.kids.find((k) => k.name === name)
const all = (node: Node | undefined, name: string): Node[] => node?.kids.flatMap((k) => (k.name === name ? [k] : all(k, name))) ?? []
const first = (node: Node | undefined, name: string): Node | undefined => all(node, name)[0]

function part(parts: Parts, path: string, bare = false): Node | undefined {
  return parts[path] && parse(strFromU8(parts[path]), bare)
}

function resolve(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const path = folder.split('/')
  for (const step of target.split('/')) {
    if (step === '..') path.pop()
    else if (step !== '.') path.push(step)
  }
  return path.join('/')
}

function relations(parts: Parts, path: string): Record<string, Relation> {
  const at = path.lastIndexOf('/')
  const folder = path.slice(0, at)
  const list = all(part(parts, `${folder}/_rels/${path.slice(at + 1)}.rels`), 'Relationship')
  return Object.fromEntries(list.map(({ attrs }) => [attrs.Id, { type: attrs.Type ?? '', target: resolve(folder, attrs.Target ?? '') }]))
}

const braced = (text: string) => (text.length > 1 ? `{${text}}` : text)

function joined(runs: Run[]): string {
  const merged: Run[] = []
  for (const run of runs) {
    const last = merged.at(-1)
    if (last?.shift === run.shift) last.text += run.text
    else if (run.text) merged.push({ ...run })
  }
  return merged.map(({ text, shift }) => (shift && text.trim() ? `${shift > 0 ? '^' : '_'}${braced(text.trim())}` : text)).join('').trim()
}

function formula(node: Node): string {
  const of = (name: string) => kid(node, name)?.kids.map(formula).join('') ?? ''
  switch (node.name) {
    case 'm:t':
      return node.text
    case 'm:f':
      return `(${of('m:num')})/(${of('m:den')})`
    case 'm:sSup':
      return `${of('m:e')}^${braced(of('m:sup'))}`
    case 'm:sSub':
      return `${of('m:e')}_${braced(of('m:sub'))}`
    case 'm:sSubSup':
      return `${of('m:e')}_${braced(of('m:sub'))}^${braced(of('m:sup'))}`
    case 'm:rad':
      return `√(${of('m:e')})`
    case 'm:d':
      return `(${node.kids.filter((k) => k.name === 'm:e').map((k) => k.kids.map(formula).join('')).join(', ')})`
    default:
      return node.kids.map(formula).join('')
  }
}

const isFormula = ({ name }: Node) => name === 'm:oMath' || name === 'm:oMathPara' || name === 'a14:m'
const chosen = (node: Node) => (kid(node, 'mc:Choice') ?? kid(node, 'mc:Fallback'))?.kids ?? []

const row = (cells: string[]) => `| ${cells.map((c) => c.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`
const table = (rows: string[][]) => (rows.length ? [row(rows[0]), row(rows[0].map(() => '---')), ...rows.slice(1).map(row)].join('\n') : '')

function picture(node: Node, name: string, links: Record<string, Relation>): string {
  const about = first(node, name)?.attrs.descr?.replace(/\s+/g, ' ').trim()
  const file = links[first(node, 'a:blip')?.attrs['r:embed'] ?? '']?.target
  const facts = [about, file].filter(Boolean).join(', ')
  return facts ? `[Bild: ${facts}]` : '[Bild]'
}

const drawnRuns = (nodes: Node[]): Run[] =>
  nodes.flatMap((node) => {
    if (node.name === 'a:r' || node.name === 'a:fld') return [{ text: kid(node, 'a:t')?.text ?? '', shift: Math.sign(Number(kid(node, 'a:rPr')?.attrs.baseline ?? 0)) }]
    if (node.name === 'a:br') return [{ text: ' ', shift: 0 }]
    if (isFormula(node)) return [{ text: formula(node), shift: 0 }]
    return node.name === 'mc:AlternateContent' ? drawnRuns(chosen(node)) : []
  })

const drawnLines = (body: Node | undefined) =>
  all(body, 'a:p').flatMap((p) => {
    const text = joined(drawnRuns(p.kids))
    return text ? [{ text, level: Number(kid(p, 'a:pPr')?.attrs.lvl ?? 0) }] : []
  })

const bullets = (lines: { text: string; level: number }[]) => lines.map(({ text, level }) => `${'  '.repeat(level)}- ${text}`).join('\n')

function slide(parts: Parts, path: string, n: number): string[] {
  const root = first(part(parts, path), 'p:sld')
  if (!root) return []
  const links = relations(parts, path)
  let title = ''
  const blocks: string[] = []
  const walk = (nodes: Node[]) => {
    for (const node of nodes) {
      const type = first(node, 'p:ph')?.attrs.type ?? ''
      if (node.name === 'p:sp') {
        const lines = FURNITURE.has(type) ? [] : drawnLines(kid(node, 'p:txBody'))
        if (/title/i.test(type) && type !== 'subTitle') title = [title, ...lines.map((l) => l.text)].filter(Boolean).join(' ')
        else if (lines.length) blocks.push(bullets(lines))
      } else if (node.name === 'p:grpSp') walk(node.kids)
      else if (node.name === 'mc:AlternateContent') walk(chosen(node))
      else if (node.name === 'p:pic') blocks.push(picture(node, 'p:cNvPr', links))
      else if (node.name === 'p:graphicFrame') {
        const grid = first(node, 'a:tbl')
        const data = links[first(node, 'dgm:relIds')?.attrs['r:dm'] ?? '']
        if (grid) blocks.push(table(all(grid, 'a:tr').map((tr) => all(tr, 'a:tc').map((tc) => drawnLines(tc).map((l) => l.text).join(' ')))))
        else if (data) blocks.push(bullets(drawnLines(part(parts, data.target)).map(({ text }) => ({ text, level: 0 }))))
        else blocks.push('[Diagramm]')
      }
    }
  }
  walk(first(root, 'p:spTree')?.kids ?? [])
  const notes = Object.values(links).find((l) => l.type.endsWith('/notesSlide'))
  const said = all(notes && part(parts, notes.target), 'p:sp')
    .filter((sp) => first(sp, 'p:ph')?.attrs.type === 'body')
    .flatMap((sp) => drawnLines(kid(sp, 'p:txBody')).map((l) => l.text))
  if (said.length) blocks.push(`Notizen: ${said.join('\n')}`)
  return [`## Folie ${n}${root.attrs.show === '0' ? ' (ausgeblendet)' : ''}${title ? `: ${title}` : ''}`, ...blocks.filter(Boolean)]
}

function slides(parts: Parts): string[] {
  const links = relations(parts, 'ppt/presentation.xml')
  const pages = all(part(parts, 'ppt/presentation.xml'), 'p:sldId').flatMap(({ attrs }) => links[attrs['r:id']]?.target ?? [])
  const found = pages.map((path, i) => slide(parts, path, i + 1))
  return found.some((blocks) => blocks.length > 1 || blocks[0]?.includes(':')) ? found.flat() : []
}

interface Style {
  heading: number
  list: number | null
}

const depth = (numbered: Node | undefined) => Number(kid(numbered, 'w:ilvl')?.attrs['w:val'] ?? 0)

function styles(parts: Parts): Record<string, Style> {
  const found = all(part(parts, 'word/styles.xml'), 'w:style').map((style): [string, Style] => {
    const name = kid(style, 'w:name')?.attrs['w:val'] ?? ''
    const numbered = kid(kid(style, 'w:pPr'), 'w:numPr')
    const heading = /^title$/i.test(name) ? 1 : Number(/^heading (\d)$/i.exec(name)?.[1] ?? 0)
    return [style.attrs['w:styleId'], { heading, list: numbered && !heading ? Math.max(depth(numbered), Number(/ (\d)$/.exec(name)?.[1] ?? 1) - 1) : null }]
  })
  return Object.fromEntries(found)
}

const writtenRuns = (nodes: Node[], links: Record<string, Relation>): Run[] =>
  nodes.flatMap((node): Run[] => {
    switch (node.name) {
      case 'w:r': {
        const raised = first(kid(node, 'w:rPr'), 'w:vertAlign')?.attrs['w:val']
        const shift = raised === 'superscript' ? 1 : raised === 'subscript' ? -1 : 0
        return writtenRuns(node.kids, links).map((run) => ({ ...run, shift }))
      }
      case 'w:t':
        return [{ text: node.text, shift: 0 }]
      case 'w:tab':
        return [{ text: '\t', shift: 0 }]
      case 'w:br':
      case 'w:cr':
        return [{ text: '\n', shift: 0 }]
      case 'w:noBreakHyphen':
        return [{ text: '-', shift: 0 }]
      case 'w:drawing':
      case 'w:pict': {
        const box = all(node, 'w:txbxContent').flatMap((x) => all(x, 'w:p').map((p) => joined(writtenRuns(p.kids, links))))
        return [{ text: box.length ? box.filter(Boolean).join('\n') : picture(node, 'wp:docPr', links), shift: 0 }]
      }
      case 'm:oMath':
      case 'm:oMathPara':
        return [{ text: formula(node), shift: 0 }]
      case 'mc:AlternateContent':
        return writtenRuns(chosen(node), links)
      case 'w:hyperlink':
      case 'w:ins':
      case 'w:smartTag':
      case 'w:sdt':
      case 'w:sdtContent':
      case 'w:fldSimple':
        return writtenRuns(node.kids, links)
      default:
        return []
    }
  })

function written(parts: Parts): string[] {
  const known = styles(parts)
  const links = relations(parts, 'word/document.xml')
  const blocks: string[] = []
  let list = false
  const add = (text: string, item: boolean) => {
    if (item && list) blocks.push(`${blocks.pop()}\n${text}`)
    else blocks.push(text)
    list = item
  }
  const walk = (nodes: Node[]) => {
    for (const node of nodes) {
      if (node.name === 'w:tbl') add(table(node.kids.filter((k) => k.name === 'w:tr').map((tr) => tr.kids.filter((k) => k.name === 'w:tc').map((tc) => all(tc, 'w:p').map((p) => joined(writtenRuns(p.kids, links))).filter(Boolean).join(' ')))), false)
      else if (node.name === 'w:sdt' || node.name === 'w:sdtContent') walk(node.kids)
      else if (node.name === 'w:p') {
        const text = joined(writtenRuns(node.kids, links))
        const props = kid(node, 'w:pPr')
        const style = known[kid(props, 'w:pStyle')?.attrs['w:val'] ?? '']
        const numbered = kid(props, 'w:numPr')
        const list = numbered ? depth(numbered) : (style?.list ?? null)
        if (!text) continue
        if (style?.heading) add(`${'#'.repeat(style.heading + 1)} ${text}`, false)
        else add(list === null ? text : `${'  '.repeat(list)}- ${text}`, list !== null)
      }
    }
  }
  walk(first(part(parts, 'word/document.xml'), 'w:body')?.kids ?? [])
  return blocks
}

const DATES = new Set([14, 15, 16, 17, 22])
const DAY_ZERO = Date.UTC(1899, 11, 30)

function dayStyles(parts: Parts): Set<number> {
  const root = part(parts, 'xl/styles.xml', true)
  const own = all(root, 'numFmt').filter(({ attrs }) => /[dy]/i.test((attrs.formatCode ?? '').replace(/\[[^\]]*\]|"[^"]*"|\\./g, ''))).map(({ attrs }) => Number(attrs.numFmtId))
  const days = new Set([...DATES, ...own])
  return new Set(all(first(root, 'cellXfs'), 'xf').flatMap(({ attrs }, i) => (days.has(Number(attrs.numFmtId)) ? [i] : [])))
}

const asDay = (serial: string) => new Date(DAY_ZERO + Math.floor(Number(serial)) * 86_400_000).toISOString().slice(0, 10).split('-').reverse().join('.')

const columnOf = (cell: string) => [...(/^[A-Z]+/.exec(cell)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

function sheets(parts: Parts): string[] {
  const links = relations(parts, 'xl/workbook.xml')
  const words = all(part(parts, 'xl/sharedStrings.xml', true), 'si').map((si) => all(si, 't').map((t) => t.text).join(''))
  const days = dayStyles(parts)
  const value = (c: Node): string => {
    const text = kid(c, 'v')?.text ?? ''
    if (c.attrs.t === 's') return words[Number(text)] ?? ''
    if (c.attrs.t === 'inlineStr') return all(c, 't').map((t) => t.text).join('')
    if (!text) return kid(c, 'f') ? `=${kid(c, 'f')!.text}` : ''
    return days.has(Number(c.attrs.s)) && Number(text) >= 1 ? asDay(text) : text
  }
  return all(part(parts, 'xl/workbook.xml', true), 'sheet').flatMap(({ attrs }) => {
    const target = links[attrs['r:id']]?.target
    const rows = all(target ? part(parts, target, true) : undefined, 'row')
      .slice(0, MAX_ROWS)
      .map((r) => {
        const cells: string[] = []
        for (const c of all(r, 'c')) {
          const at = columnOf(c.attrs.r ?? '')
          if (at < MAX_COLUMNS) cells[at] = value(c)
        }
        return Array.from(cells, (x) => x ?? '')
      })
      .filter((cells) => cells.some((c) => c.trim()))
    const width = Math.max(0, ...rows.map((cells) => cells.length))
    return rows.length ? [`## ${attrs.name}`, table(rows.map((cells) => Array.from({ length: width }, (_, i) => cells[i] ?? '')))] : []
  })
}

const KINDS: [ending: RegExp, read: (parts: Parts) => string[]][] = [
  [/\.(pptx|pptm|ppsx)$/i, slides],
  [/\.(docx|docm)$/i, written],
  [/\.(xlsx|xlsm)$/i, sheets],
]

export function officeText(name: string, bytes: Uint8Array): string | null {
  const read = KINDS.find(([ending]) => ending.test(name))?.[1]
  if (!read) return null
  try {
    const blocks = read(unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/i.test(f.name) && f.originalSize < MAX_PART })).filter(Boolean)
    if (!blocks.length) return null
    const text = [`# ${name}`, ...blocks].join('\n\n')
    return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n(Hier gekürzt.)` : text
  } catch {
    return null
  }
}
