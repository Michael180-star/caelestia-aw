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

describe('a tapped notification', () => {
  it('leads to the place it is about', () => {
    ui.set({ screen: 'week', planDay: '2026-12-24', menu: true })
    ui.follow('plan')
    expect(ui.get()).toMatchObject({ screen: 'day', planDay: null, menu: false })
    ui.follow('login-pro')
    expect(ui.get()).toMatchObject({ screen: 'accounts', menu: false })
    ui.follow('learn-f1')
    expect(ui.get()).toMatchObject({ screen: 'learn', learn: { type: 'subject', id: 'f1' }, menu: false })
  })

  it('stays where you are when it has no place of its own', () => {
    ui.set({ screen: 'week' })
    ui.follow('limit')
    ui.follow('cloud-job-1')
    expect(ui.get().screen).toBe('week')
  })
})
