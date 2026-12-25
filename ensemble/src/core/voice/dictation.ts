const QUIET_ROUNDS = 3

const words = (text: string) => text.split(/\s+/).filter(Boolean)

export class Field {
  private base: string
  private shown: string
  private heard = ''
  private seen = ''

  constructor(text: string) {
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
    const gap = !this.base || /\s$/.test(this.base) || inWord ? '' : ' '
    this.shown = rest.trim() ? this.base + gap + rest.trim() : this.base
    return this.shown
  }
}

export async function sentences(listen: (onPartial: (text: string) => void) => Promise<string>, over: () => boolean, onText: (text: string) => void): Promise<string> {
  const said: string[] = []
  const all = (more = '') => [...said, more].filter(Boolean).join(' ')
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

export class Transcript {
  private said: string[] = []
  private queue: Promise<void> = Promise.resolve()
  private open = 0
  private failure: unknown = null

  constructor(
    private write: (audio: Float32Array) => Promise<string>,
    private changed: (text: string, busy: boolean) => void,
  ) {}

  add(audio: Float32Array): void {
    if (!audio.length) return
    this.open++
    this.changed(this.text, true)
    this.queue = this.queue
      .then(() => this.write(audio))
      .then(
        (text) => void (text && this.said.push(text)),
        (e: unknown) => void (this.failure ??= e),
      )
      .then(() => this.changed(this.text, --this.open > 0))
  }

  async finish(): Promise<string> {
    await this.queue
    if (this.failure && !this.said.length) throw this.failure
    return this.text
  }

  private get text(): string {
    return this.said.reduce((all, next) => (/[.!?]$/.test(all) ? `${all} ${next[0].toUpperCase()}${next.slice(1)}` : `${all} ${next}`.trim()), '')
  }
}
