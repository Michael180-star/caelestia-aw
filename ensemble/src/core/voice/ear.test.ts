import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hear, type Ear, type Heard } from './ear'

const SILENT = 7
const TIMEOUT = 6
const BUSY = 8

function phone() {
  const calls: ((now: Heard) => void)[] = []
  const ear: Ear = { listen: (heard) => void calls.push(heard), stop: vi.fn() }
  const texts: string[] = []
  const { said, stop } = hear(ear, (text) => texts.push(text))
  const result = said.catch((e: Error) => e)
  return { ear, calls, texts, stop, result, say: (now: Heard) => calls.at(-1)!(now) }
}

const over = (error: number): Heard => ({ error, over: true })

describe('one sentence on the phone', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('ends when Android says it is complete, with every word', async () => {
    const { result, say, texts } = phone()
    say({ text: 'Zahnarzt' })
    say({ text: 'Zahnarzt Donnerstag' })
    say({ text: 'Zahnarzt Donnerstag 15 Uhr', over: true })
    expect(await result).toBe('Zahnarzt Donnerstag 15 Uhr')
    expect(texts).toEqual(['Zahnarzt', 'Zahnarzt Donnerstag', 'Zahnarzt Donnerstag 15 Uhr'])
  })

  it('keeps what it heard when it breaks off', async () => {
    const { result, say } = phone()
    say({ text: 'Zahnarzt am' })
    say(over(2))
    expect(await result).toBe('Zahnarzt am')
  })

  it.each([SILENT, TIMEOUT])('is empty when nobody speaks (%i)', async (code) => {
    const { result, say, calls } = phone()
    say(over(code))
    expect(await result).toBe('')
    expect(calls).toHaveLength(1)
  })

  it('tries again when Android was not ready', async () => {
    const { result, say, calls } = phone()
    say(over(BUSY))
    await vi.advanceTimersByTimeAsync(500)
    expect(calls).toHaveLength(2)
    say({ text: 'Gym', over: true })
    expect(await result).toBe('Gym')
  })

  it('gives up when Android never gets ready', async () => {
    const { result, say, calls } = phone()
    for (let n = 0; n < 6; n++) {
      say(over(BUSY))
      await vi.advanceTimersByTimeAsync(500)
    }
    expect(await result).toEqual(new Error('failed'))
    expect(calls).toHaveLength(4)
  })

  it('does not listen to an earlier try', async () => {
    const { result, say, calls, texts } = phone()
    say(over(BUSY))
    await vi.advanceTimersByTimeAsync(500)
    calls[0]({ text: 'alt', over: true })
    say({ text: 'neu', over: true })
    expect(await result).toBe('neu')
    expect(texts).toEqual(['neu'])
  })

  it.each([
    [1, 'offline'],
    [2, 'offline'],
    [4, 'offline'],
    [3, 'microphone'],
    [9, 'denied'],
    [12, 'unavailable'],
    [13, 'unavailable'],
  ])('says why it cannot listen (%i: %s)', async (code, why) => {
    const { result, say, calls } = phone()
    say(over(code))
    expect(await result).toEqual(new Error(why))
    expect(calls).toHaveLength(1)
  })

  it('waits for the last words when it is stopped by hand', async () => {
    const { result, say, stop, ear } = phone()
    say({ text: 'Müll' })
    stop()
    stop()
    expect(ear.stop).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    say({ text: 'Müll rausbringen', over: true })
    expect(await result).toBe('Müll rausbringen')
  })

  it('does not wait for them forever', async () => {
    const { result, say, stop } = phone()
    say({ text: 'Müll' })
    stop()
    await vi.advanceTimersByTimeAsync(3000)
    expect(await result).toBe('Müll')
  })

  it('ends at once when it is stopped between two tries', async () => {
    const { result, say, stop, calls } = phone()
    say(over(BUSY))
    stop()
    expect(await result).toBe('')
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toHaveLength(1)
  })

  it('takes nothing for an error after it was stopped by hand', async () => {
    const { result, say, stop } = phone()
    stop()
    say(over(5))
    expect(await result).toBe('')
  })

  it('asks for the result when Android never ends a sentence', async () => {
    const { result, say, ear } = phone()
    say({ text: 'Und dann' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ear.stop).toHaveBeenCalledTimes(1)
    say({ text: 'Und dann noch', over: true })
    expect(await result).toBe('Und dann noch')
  })
})
