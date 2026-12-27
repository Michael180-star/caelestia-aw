import { describe, expect, it, vi } from 'vitest'
import { late } from './late'

const settle = () => new Promise((ok) => setTimeout(ok))

describe('loading something late', () => {
  it('loads once and tells everyone who waits', async () => {
    const load = vi.fn(async () => 'da')
    const thing = late(load)
    const told = [vi.fn(), vi.fn()]
    expect(load).not.toHaveBeenCalled()
    told.forEach((tell) => thing.watch(tell))
    expect(thing.get()).toBeNull()
    await settle()
    expect(thing.get()).toBe('da')
    expect(told.map((tell) => tell.mock.calls.length)).toEqual([1, 1])
    thing.watch(vi.fn())
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('leaves alone who is gone', async () => {
    const thing = late(async () => 1)
    const tell = vi.fn()
    thing.watch(tell)()
    await settle()
    expect(tell).not.toHaveBeenCalled()
    expect(thing.get()).toBe(1)
  })

  it('tries again for the next one after a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('da')
    const thing = late(load)
    const tell = vi.fn()
    thing.watch(tell)
    await settle()
    expect(thing.get()).toBeNull()
    expect(tell).not.toHaveBeenCalled()
    thing.watch(vi.fn())
    await settle()
    expect(thing.get()).toBe('da')
    expect(tell).toHaveBeenCalledTimes(1)
  })
})
