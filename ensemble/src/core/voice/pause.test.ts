import { describe, expect, it } from 'vitest'
import { PauseDetector, type PauseState } from './pause'

const options = { frameMs: 50, startMs: 150, silenceMs: 1000, waitMs: 2000, maxMs: 6000 }

function feed(d: PauseDetector, level: number, ms: number): PauseState[] {
  return Array.from({ length: ms / options.frameMs }, () => d.push(level))
}

describe('PauseDetector', () => {
  it('gives up when nobody speaks', () => {
    const d = new PauseDetector(options)
    const states = feed(d, 0.002, 2000)
    expect(states.at(-2)).toBe('waiting')
    expect(states.at(-1)).toBe('nothing')
  })

  it('ends after a pause once speech was heard', () => {
    const d = new PauseDetector(options)
    feed(d, 0.002, 300)
    expect(feed(d, 0.1, 800).at(-1)).toBe('speaking')
    expect(d.speechStart).toBe(6)
    const pause = feed(d, 0.002, 1000)
    expect(pause.at(-2)).toBe('speaking')
    expect(pause.at(-1)).toBe('done')
    expect(d.trailing).toBe(20)
    expect(d.push(0.1)).toBe('done')
  })

  it('hears speech that starts right away', () => {
    const d = new PauseDetector(options)
    feed(d, 0.1, 200)
    feed(d, 0.003, 100)
    feed(d, 0.1, 600)
    expect(d.state).toBe('speaking')
    expect(feed(d, 0.003, 1000).at(-1)).toBe('done')
  })

  it('ignores a click and keeps waiting', () => {
    const d = new PauseDetector(options)
    feed(d, 0.002, 300)
    expect(feed(d, 0.2, 100).at(-1)).toBe('waiting')
    expect(feed(d, 0.002, 1600).at(-1)).toBe('nothing')
  })

  it('keeps listening through short pauses between words', () => {
    const d = new PauseDetector(options)
    feed(d, 0.002, 300)
    feed(d, 0.1, 500)
    feed(d, 0.002, 600)
    feed(d, 0.1, 500)
    expect(feed(d, 0.002, 900).at(-1)).toBe('speaking')
  })

  it('does not take steady background noise for speech', () => {
    const d = new PauseDetector(options)
    expect(feed(d, 0.03, 2000).at(-1)).toBe('nothing')
  })

  it('hears speech over background noise', () => {
    const d = new PauseDetector(options)
    feed(d, 0.03, 500)
    expect(feed(d, 0.25, 500).at(-1)).toBe('speaking')
    expect(feed(d, 0.03, 1000).at(-1)).toBe('done')
  })

  it('stops at the time limit', () => {
    const d = new PauseDetector(options)
    feed(d, 0.002, 100)
    const states = feed(d, 0.1, 5900)
    expect(states.at(-2)).toBe('speaking')
    expect(states.at(-1)).toBe('done')
  })
})
