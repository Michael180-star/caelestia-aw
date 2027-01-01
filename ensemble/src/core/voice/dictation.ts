const QUIET_ROUNDS = 3

const SHORT = /(?:^|[^\p{L}\p{N}])(?:\p{L}|\d+|dr|prof|mag|ing|hr|fr|st|str|nr|ca|bzw|usw|etc|evtl|ggf|inkl|tel|max|min|std|mr|mrs|ms)\.$/iu

export const linePerSentence = (text: string) => text.replace(/(\S+[.!?])[^\S\n]+(?=\p{Lu})/gu, (all, word: string) => (SHORT.test(word) ? all : `${word}\n`))

const LETTER = /[\p{L}\p{N}]/u

function letters(text: string) {
  const found = [...text.matchAll(/[\p{L}\p{N}]/gu)]
  return { said: found.map((m) => m[0].toLowerCase()), ends: found.map((m) => m.index + m[0].length) }
}

// Wie viele Zeichen von `heard` dem entsprechen, was vorher als `seen` gehört wurde, auch wenn Wörter seitdem anders geschrieben sind.
function covered(seen: string, heard: string): number {
  if (heard.startsWith(seen)) return seen.length
  const { said: before } = letters(seen)
  const { said: after, ends } = letters(heard)
  let same = 0
  while (same < before.length && before[same] === after[same]) same++
  let row = Array.from({ length: after.length - same + 1 }, (_, j) => j)
  for (let i = same; i < before.length; i++) {
    const next = [row[0] + 1]
    for (let j = 1; j < row.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (before[i] === after[same + j - 1] ? 0 : 1))
    row = next
  }
  const count = same + row.indexOf(Math.min(...row))
  const at = count ? ends[count - 1] : 0
  if (!LETTER.test(heard.slice(at, at + 1))) return at
  const begun = seen.match(/[\p{L}\p{N}]+$/u)?.[0].toLowerCase()
  if (begun && heard.slice(0, at).toLowerCase().endsWith(begun)) return at
  return at + heard.slice(at).match(/^[\p{L}\p{N}]+/u)![0].length
}

export class Field {
  private base: string
  private live = ''
  private shown: string
  private heard = ''
  private seen = ''

  constructor(
    text: string,
    private glue = ' ',
  ) {
    this.base = this.shown = text
  }

  next(now: string, heard: string): string {
    if (now !== this.shown) this.corrected(now)
    this.heard = heard.trimEnd()
    const { base, seen } = this
    let rest = this.heard.slice(covered(seen, heard))
    if (seen && !base) rest = rest.replace(/^[\p{L}\p{N}]+/u, '')
    if (!base || /[\s\p{P}]$/u.test(base)) rest = rest.replace(/^[.,!?;:…]+/, '')
    this.live = rest.trim()
    const space = rest.match(/^\s*/)![0]
    const between = !seen ? this.glue : space.includes('\n') ? '\n' : space && ' '
    this.shown = this.live ? base + (!base || /\s$/.test(base) ? '' : between) + this.live : base
    return this.shown
  }

  private corrected(now: string): void {
    let kept = 0
    while (kept < this.live.length && kept < now.length && now.at(-1 - kept) === this.shown.at(-1 - kept)) kept++
    const all = kept === this.live.length && !/\S$/.test(now.slice(0, now.length - kept))
    if (!all) kept -= this.live.slice(this.live.length - kept).search(/\s|$/)
    this.base = now.slice(0, now.length - kept)
    if (!all) this.seen = this.heard.slice(0, this.heard.length - kept)
  }
}

export async function sentences(listen: (onPartial: (text: string) => void) => Promise<string>, over: () => boolean, onText: (text: string) => void): Promise<string> {
  const said: string[] = []
  const all = (more = '') => [...said, more].filter(Boolean).join('\n')
  for (let quiet = 0; !over() && quiet < QUIET_ROUNDS; ) {
    const text = await listen((part) => onText(all(part))).catch((e: unknown) => {
      if (!said.length) throw e
      return null
    })
    if (text === null) break
    quiet = text ? 0 : quiet + 1
    if (!text) continue
    said.push(text)
    onText(all())
  }
  return all()
}
