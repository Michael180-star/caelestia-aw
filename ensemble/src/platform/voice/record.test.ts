import { describe, expect, it } from 'vitest'
import { PauseDetector } from '../../core/voice/pause'
import { speechOf } from './record'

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
