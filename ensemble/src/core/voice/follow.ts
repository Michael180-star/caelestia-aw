import { joined, lastWord, startsWord, written, type Piece } from './words'

const LOUD_MS = 40
const STEP_MS = 300
const WAIT_MS = 8000
const IDLE_MS = 20_000
const MUTE_MS = 4000
const WHOLE_MS = 900
const THINK_MS = 2200
const EMPTY_MS = 3000
const BEFORE_MS = 1000
const LONG_MS = 10_000
const LONGEST_MS = 24_000
const FRESH_MS = 1500
const GAP_MS = 400

const MARK = /[.!?]+$/

// Zeiten in ms seit dem Start der Aufnahme, die Stücke zählen ab dem Anfang des gehörten Abschnitts.
export interface Heard {
  pieces: Piece[]
  until: number
  loud: number[]
}

export interface Tape {
  hear(from: number, last: boolean): Promise<Heard>
  halt(): Promise<void>
  close(): void
}

export interface FollowOptions {
  continuous?: boolean
  onText(text: string): void
}

interface Cut {
  upto: number
  between: [from: number, to: number]
}

function cutOf(live: Piece[], length: number, until: number): Cut | null {
  const word = lastWord(live)!
  const quiet = until - word.at
  if ((quiet >= WHOLE_MS && MARK.test(written(live))) || (quiet >= THINK_MS && length >= LONG_MS)) return { upto: live.length, between: [word.at, word.at + WHOLE_MS] }
  if (length < LONG_MS) return null
  let widest = 0
  let cut: Cut | null = null
  live.forEach((p, upto) => {
    if (!upto || !startsWord(p) || p.at > until - FRESH_MS) return
    const before = live.slice(0, upto)
    const from = lastWord(before)!.at
    const gap = p.at - from
    const sentence = MARK.test(written(before))
    if (sentence ? gap < GAP_MS && length < LONGEST_MS : length < LONGEST_MS) return
    if (length < LONGEST_MS || gap >= widest) cut = { upto, between: [from, p.at] }
    widest = Math.max(widest, gap)
  })
  return cut
}

function quietest(loud: number[], from: number, [start, end]: [number, number]): number {
  const frame = (ms: number) => Math.floor((ms - from) / LOUD_MS)
  const around = (i: number) => (loud[i - 1] ?? 0) + loud[i] + (loud[i + 1] ?? 0)
  let best = frame(start) + 1
  for (let i = best; i < Math.min(loud.length - 1, frame(end)); i++) if (around(i) < around(best)) best = i
  return from + best * LOUD_MS + LOUD_MS / 2
}

export function follow(tape: Tape, { continuous, onText }: FollowOptions): { said: Promise<string>; stop(): void } {
  let stopped = false
  let wake = () => {}
  const rest = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, stopped ? 0 : ms)
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })

  const listen = async (keep: (text: string) => void) => {
    const done: Piece[] = []
    let from = 0
    let sound = false
    const opened = Date.now()
    for (;;) {
      const last = stopped
      if (last) await tape.halt()
      const began = Date.now()
      const { pieces, until, loud } = await tape.hear(from, last)
      const live = joined(pieces, from)
      const text = written([...done, ...live], continuous ? '\n' : ' ')
      keep(text)
      const word = lastWord(live) ?? lastWord(done)
      const quiet = until - (word?.at ?? 0)
      const whole = MARK.test(text)
      if (word) onText(quiet >= WHOLE_MS || last ? text : text.replace(MARK, ''))
      sound ||= loud.some((level) => level > 0)
      if (last) return text
      if (!sound && Date.now() - opened >= MUTE_MS) throw new Error('microphone')
      if (quiet >= (continuous ? IDLE_MS : !word ? WAIT_MS : whole ? WHOLE_MS : THINK_MS)) return text
      if (live.length) {
        const cut = cutOf(live, until - from, until)
        if (cut) {
          done.push(...live.slice(0, cut.upto))
          from = quietest(loud, from, cut.between)
        }
      } else if (until - from > EMPTY_MS) from = until - BEFORE_MS
      await rest(Math.max(STEP_MS, Date.now() - began))
    }
  }

  let kept = ''
  const said = listen((text) => (kept = text))
    .catch((e: unknown) => {
      if (kept) return kept
      throw e
    })
    .finally(() => tape.close())
  return {
    said,
    stop() {
      stopped = true
      wake()
    },
  }
}
