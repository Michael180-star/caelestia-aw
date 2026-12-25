import { describe, expect, it } from 'vitest'
import { PauseDetector } from '../../core/voice/pause'
import { Segmenter, speechOf } from './record'

const options = { frameMs: 50, startMs: 150, silenceMs: 1100, waitMs: 8000, maxMs: 60_000 }

function take(levels: number[]) {
  const d = new PauseDetector(options)
  const frames = levels.map((level, i) => {
    const f = new Float32Array(800).fill(level)
    f[0] = i
    d.push(level)
    return f
  })
  return { d, frames }
}

describe('speechOf', () => {
  it('keeps a little before the speech and trims the long pause after it', () => {
    const { d, frames } = take([...Array(20).fill(0.002), ...Array(10).fill(0.2), ...Array(22).fill(0.002)])
    expect(d.state).toBe('done')
    const out = speechOf(frames, d)
    expect(out.length).toBe((6 + 10 + 6) * 800)
    expect(out[0]).toBe(14)
    expect(out[out.length - 800]).toBe(35)
  })

  it('returns nothing when nobody spoke', () => {
    const { d, frames } = take(Array(30).fill(0.002))
    expect(speechOf(frames, d).length).toBe(0)
  })

  it('keeps everything up to now when stopped while speaking', () => {
    const { d, frames } = take([0.002, 0.002, 0.2, 0.2, 0.2, 0.2, 0.002, 0.002])
    expect(d.state).toBe('speaking')
    expect(speechOf(frames, d).length).toBe(8 * 800)
  })
})

describe('Segmenter', () => {
  const run = (levels: number[], o = options) => {
    const said: number[] = []
    const cut = new Segmenter(o, (audio) => said.push(audio.length / 800))
    const used = levels.findIndex((level) => !cut.push(new Float32Array(800).fill(level)))
    return { said, used: used < 0 ? levels.length : used + 1, rest: cut.rest().length / 800 }
  }
  const quiet = (n: number) => Array(n).fill(0.002)
  const loud = (n: number) => Array(n).fill(0.2)

  it('hands over every sentence and keeps listening until it stays quiet', () => {
    expect(run([...quiet(10), ...loud(20), ...quiet(30), ...loud(12), ...quiet(400)])).toEqual({ said: [32, 24], used: 10 + 20 + 30 + 12 + 22 + 160, rest: 0 })
  })

  it('has the sentence that was still running when it is stopped', () => {
    expect(run([...quiet(10), ...loud(20), ...quiet(30), ...loud(12)])).toEqual({ said: [32], used: 72, rest: 18 })
  })

  it('cuts a speech without pauses into pieces and loses nothing', () => {
    const { said, rest } = run([...quiet(4), ...loud(100)], { ...options, maxMs: 2000 })
    expect(said).toEqual([40, 40])
    expect(said.reduce((n, x) => n + x, 0) + rest).toBe(104)
  })

  it('ends after the first sentence when nobody wants the pieces', () => {
    const cut = new Segmenter(options)
    const levels = [...quiet(10), ...loud(20), ...quiet(30)]
    expect(levels.findIndex((level) => !cut.push(new Float32Array(800).fill(level)))).toBe(10 + 20 + 22 - 1)
    expect(cut.rest().length / 800).toBe(32)
  })
})
