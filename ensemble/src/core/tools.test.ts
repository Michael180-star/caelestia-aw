import { beforeEach, describe, expect, it } from 'vitest'
import { handleTool, parseSchedule, type ToolDeps } from './tools'
import { initialState, store } from './store'
import type { ToolCall } from './types'

beforeEach(() => store.set(initialState(), true))

const deps: ToolDeps = { startTask: () => {}, notify: () => {}, asked: () => {}, device: 'pc' }
const call = (input: Record<string, unknown>): ToolCall => ({ name: 'create_routine', input, threadId: 'main' })

describe('routine tool', () => {
  it('reads days the way people and cron write them', () => {
    expect(parseSchedule({ schedule: 'daily', time: '9:05', days: '1, 2,' })).toEqual({ type: 'daily', time: '09:05', days: [1, 2] })
    expect(parseSchedule({ schedule: 'daily', time: '07:00', days: '7' })).toEqual({ type: 'daily', time: '07:00', days: [0] })
    expect(parseSchedule({ schedule: 'daily', time: '07:00', days: 'Montag' })).toBeNull()
    expect(parseSchedule({ schedule: 'daily', time: '25:00' })).toBeNull()
  })

  it('keeps intervals inside what the editor offers', () => {
    expect(parseSchedule({ schedule: 'interval', every_hours: '3' })).toMatchObject({ everyHours: 3, from: '09:00', to: '18:00' })
    expect(parseSchedule({ schedule: 'interval', every_hours: 30, from: '22:00', to: '2:00' })).toMatchObject({ everyHours: 12, to: '02:00' })
    expect(parseSchedule({ schedule: 'interval', every_hours: 3, from: 'abends' })).toBeNull()
    expect(parseSchedule({ schedule: 'interval' })).toBeNull()
  })

  it('refuses a one-off time that has already passed', async () => {
    const reply = await handleTool(call({ title: 'Erinnerung', prompt: 'Erinnere mich', schedule: 'once', at: new Date(Date.now() - 60_000).toISOString() }), deps)
    expect(reply).toMatch(/^Fehler/)
    expect(Object.keys(store.get().routines)).toHaveLength(0)
  })
})

describe('output tool', () => {
  it('files an unknown kind under other', async () => {
    await handleTool({ name: 'add_output', input: { name: 'Bericht', path: '/tmp/bericht.pdf', kind: 'pdf' }, threadId: 'main' }, deps)
    expect(Object.values(store.get().outputs).map((o) => o.kind)).toEqual(['other'])
  })
})
