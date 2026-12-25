import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ui } from './state'

beforeEach(() => {
  vi.useFakeTimers()
  ui.set({ toast: null })
})
afterEach(() => void vi.useRealTimers())

describe('toasts', () => {
  it('leave by themselves', () => {
    ui.toast('Gespeichert')
    expect(ui.get().toast).toMatchObject({ text: 'Gespeichert' })
    vi.advanceTimersByTime(3600)
    expect(ui.get().toast).toBeNull()
  })

  it('offer a way back, long enough to reach for it, and only once', () => {
    const run = vi.fn()
    ui.toast('Gelöscht', { label: 'Rückgängig', run })
    vi.advanceTimersByTime(5000)
    ui.get().toast!.action!.run()
    expect(run).toHaveBeenCalledTimes(1)
    expect(ui.get().toast).toBeNull()
  })
})
