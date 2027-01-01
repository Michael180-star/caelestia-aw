const QUIET_ROUNDS = 3

const SHORT = /(?:^|[^\p{L}\p{N}])(?:\p{L}|\d+|dr|prof|mag|ing|hr|fr|st|str|nr|ca|bzw|usw|etc|evtl|ggf|inkl|tel|max|min|std|mr|mrs|ms)\.$/iu

const words = (text: string) => text.split(/\s+/).filter(Boolean)

export const linePerSentence = (text: string) => text.replace(/(\S+[.!?])[^\S\n]+(?=\p{Lu})/gu, (all, word: string) => (SHORT.test(word) ? all : `${word}\n`))

export class Field {
  private base: string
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
    if (now !== this.shown) {
      this.base = now
      this.seen = this.heard
    }
    this.heard = heard
    const known = heard.startsWith(this.seen)
    const rest = known ? heard.slice(this.seen.length) : words(heard).slice(words(this.seen).length).join(' ')
    const inWord = known && this.seen !== '' && this.base !== '' && /^\S/.test(rest)
    const between = known && this.seen ? (/^\s*\n/.test(rest) ? '\n' : ' ') : this.glue
    const gap = !this.base || /\s$/.test(this.base) || inWord ? '' : between
    this.shown = rest.trim() ? this.base + gap + rest.trim() : this.base
    return this.shown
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
