import { describe, expect, it } from 'vitest'
import { loudness, Reel, withSilence } from './microphone'

const frame = (level: number) => new Float32Array(800).fill(level)

describe('Reel', () => {
  it('gives back everything from a point in time and forgets what came before', () => {
    const reel = new Reel()
    for (let i = 1; i <= 10; i++) reel.push(frame(i))
    expect(reel.until).toBe(500)
    expect(reel.from(0)).toHaveLength(8000)
    const rest = reel.from(125)
    expect(rest).toHaveLength(6000)
    expect([rest[0], rest[399], rest[400], rest.at(-1)]).toEqual([3, 3, 4, 10])
    reel.push(frame(11))
    expect(reel.until).toBe(550)
    expect(reel.from(125)).toHaveLength(6800)
    expect(reel.from(550)).toHaveLength(0)
    expect(reel.from(600)).toHaveLength(0)
  })

  it('starts empty', () => {
    expect(new Reel().until).toBe(0)
    expect(new Reel().from(0)).toHaveLength(0)
  })
})

describe('sound', () => {
  it('has one level for every 40 ms', () => {
    const audio = new Float32Array(1600)
    audio.fill(0.5, 640)
    expect(loudness(audio)).toEqual([0, 0.5, 0.5])
    expect(loudness(new Float32Array(0))).toEqual([])
  })

  it('gets half a second of silence at the end, so that the last word comes out', () => {
    const audio = withSilence(frame(1))
    expect(audio).toHaveLength(8800)
    expect([audio[799], audio[800], audio.at(-1)]).toEqual([1, 0, 0])
  })
})
