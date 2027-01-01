import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { follow, type Heard, type Tape } from './follow'

type Line = [at: number, text: string]

const LOUD_MS = 40

interface Room {
  lines?: Line[]
  mute?: boolean
  dead?: boolean
  quiet?: [from: number, to: number][]
  decode?: number
  fail?: (until: number) => Error | null
}

function room({ lines = [], mute = false, dead = false, quiet = [], decode = 50, fail = () => null }: Room) {
  const start = Date.now()
  let halted = 0
  const asked: { from: number; until: number; last: boolean }[] = []
  const tape: Tape & { closed: number } = {
    closed: 0,
    async hear(from, last): Promise<Heard> {
      const until = dead ? 0 : halted || Date.now() - start
      asked.push({ from, until, last })
      await new Promise((resolve) => setTimeout(resolve, decode))
      const error = fail(until)
      if (error) throw error
      const level = (ms: number) => (mute ? 0 : quiet.some(([a, b]) => ms >= a && ms < b) ? 0.001 : 0.1)
      return {
        until,
        pieces: lines.filter(([at]) => at >= from && at <= until).map(([at, text]) => ({ at: at - from, text })),
        loud: Array.from({ length: Math.ceil((until - from) / LOUD_MS) }, (_, i) => level(from + i * LOUD_MS)),
      }
    },
    async halt() {
      halted = Date.now() - start
    },
    close() {
      tape.closed++
    },
  }
  return { tape, asked }
}

const speak = (from: number, text: string, every = 300): Line[] => text.split(/(?= )|(?=[.,!?])/).map((piece, i) => [from + i * every, piece])

function start(r: Room, continuous = false) {
  const { tape, asked } = room(r)
  const seen: string[] = []
  const ear = follow(tape, { continuous, onText: (text) => void (text !== seen.at(-1) && seen.push(text)) })
  let result: string | Error | undefined
  ear.said.then((text) => (result = text), (e: Error) => (result = e))
  return { ...ear, tape, asked, seen, over: () => result, pass: (ms: number) => vi.advanceTimersByTimeAsync(ms) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('following a voice', () => {
  it('writes along, without a full stop that may still go away', async () => {
    const ear = start({ lines: speak(500, ' Trag mir den Zahnarzt ein.') })
    await ear.pass(2000)
    expect(ear.seen.at(-1)).toMatch(/^Trag mir den Zahnarzt/)
    expect(ear.seen.join()).not.toContain('.')
    await ear.pass(3000)
    expect(ear.over()).toBe('Trag mir den Zahnarzt ein.')
    expect(ear.seen.at(-1)).toBe('Trag mir den Zahnarzt ein.')
    expect(ear.tape.closed).toBe(1)
  })

  it('ends soon after a whole sentence, but gives time to think in the middle of one', async () => {
    const whole = start({ lines: speak(500, ' Wie spät ist es?', 200) })
    const open = start({ lines: [...speak(500, ' Ich brauche noch', 200), ...speak(2700, ' Milch und Brot.', 200)] })
    await whole.pass(2600)
    expect(whole.over()).toBe('Wie spät ist es?')
    expect(open.over()).toBeUndefined()
    await open.pass(3000)
    expect(open.over()).toBe('Ich brauche noch Milch und Brot.')
  })

  it('goes on after a pause while dictating and starts a new line there', async () => {
    const ear = start({ lines: [...speak(500, ' Müll rausbringen.'), ...speak(5000, ' Zahnarzt am Donnerstag.')] }, true)
    await ear.pass(8000)
    expect(ear.over()).toBeUndefined()
    expect(ear.seen.at(-1)).toBe('Müll rausbringen.\nZahnarzt am Donnerstag.')
    ear.stop()
    await ear.pass(200)
    expect(ear.over()).toBe('Müll rausbringen.\nZahnarzt am Donnerstag.')
  })

  it('stops at once and still takes along the last word', async () => {
    const ear = start({ lines: speak(200, ' Schreib das auf', 400) }, true)
    await ear.pass(1020)
    ear.stop()
    await ear.pass(200)
    expect(ear.over()).toBe('Schreib das auf')
    expect(ear.asked.at(-1)).toMatchObject({ last: true })
    expect(ear.asked.filter((a) => a.last)).toHaveLength(1)
  })

  it('gives up when nobody speaks', async () => {
    const ear = start({})
    const dictation = start({}, true)
    await ear.pass(7500)
    expect(ear.over()).toBeUndefined()
    await ear.pass(1000)
    expect(ear.over()).toBe('')
    expect(dictation.over()).toBeUndefined()
    await ear.pass(12_500)
    expect(dictation.over()).toBe('')
  })

  it('ends a dictation that was forgotten', async () => {
    const ear = start({ lines: speak(500, ' Fertig.') }, true)
    await ear.pass(20_000)
    expect(ear.over()).toBeUndefined()
    await ear.pass(2500)
    expect(ear.over()).toBe('Fertig.')
  })

  it('does not listen to the same silence again and again', async () => {
    const ear = start({ lines: speak(12_000, ' Da bin ich.') }, true)
    await ear.pass(11_000)
    expect(Math.max(...ear.asked.map((a) => a.until - a.from))).toBeLessThan(4000)
    await ear.pass(3000)
    expect(ear.seen.at(-1)).toMatch(/^Da bin ich/)
  })

  it('cuts a long speech between two sentences, where it is quiet, and loses nothing', async () => {
    const sentences = Array.from({ length: 12 }, (_, i) => ` Das ist der Satz Nummer ${i}.`)
    const quiet = sentences.map((_, i): [number, number] => [3000 * i + 2150, 3000 * i + 2400])
    const ear = start({ lines: sentences.flatMap((s, i) => speak(3000 * i + 500, s, 250)), quiet }, true)
    await ear.pass(36_500)
    ear.stop()
    await ear.pass(300)
    expect(String(ear.over()).replaceAll('\n', ' ')).toBe(sentences.join('').trim())
    const cuts = [...new Set(ear.asked.map((a) => a.from))].filter((from) => from > 0 && from < 35_000)
    expect(cuts.length).toBeGreaterThan(1)
    for (const cut of cuts) expect(quiet.some(([a, b]) => cut >= a && cut <= b), `cut at ${cut}`).toBe(true)
    expect(Math.max(...ear.asked.map((a) => a.until - a.from))).toBeLessThan(16_000)
  })

  it('cuts somewhere when a speech has no full stop at all', async () => {
    const words = Array.from({ length: 150 }, (_, i) => ` Wort${i}`)
    const ear = start({ lines: speak(500, words.join(''), 300) }, true)
    await ear.pass(46_000)
    ear.stop()
    await ear.pass(300)
    expect(ear.over()).toBe(words.join('').trim())
    expect(Math.max(...ear.asked.map((a) => a.until - a.from))).toBeLessThan(27_000)
  })

  it('leaves a long pause in the middle of a sentence behind', async () => {
    const ear = start({ lines: [...speak(500, Array.from({ length: 34 }, (_, i) => ` Wort${i}`).join(''), 300), ...speak(28_000, ' und weiter.')] }, true)
    await ear.pass(27_000)
    expect(ear.asked.at(-1)!.until - ear.asked.at(-1)!.from).toBeLessThan(4000)
    await ear.pass(3000)
    expect(ear.seen.at(-1)).toMatch(/ Wort33\nund weiter\.$/)
  })

  it('takes a break as long as the last look took', async () => {
    const ear = start({ lines: speak(500, ' Langsames Handy', 500), decode: 900 }, true)
    await ear.pass(7500)
    expect(ear.asked.length).toBeLessThanOrEqual(5)
  })

  it('says so when the microphone is mute or sends nothing at all', async () => {
    const mute = start({ mute: true })
    const dead = start({ dead: true })
    await mute.pass(5000)
    for (const ear of [mute, dead]) {
      expect(ear.over()).toEqual(new Error('microphone'))
      expect(ear.tape.closed).toBe(1)
    }
  })

  it('keeps what was said when listening breaks off', async () => {
    const broken = (after: number) => (until: number) => (until > after ? new Error('unavailable') : null)
    const late = start({ lines: speak(500, ' Immerhin das'), fail: broken(2000) }, true)
    const early = start({ fail: broken(0) })
    await late.pass(3000)
    expect(late.over()).toBe('Immerhin das')
    expect(early.over()).toEqual(new Error('unavailable'))
  })
})
