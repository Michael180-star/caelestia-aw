import { describe, expect, it } from 'vitest'
import type { LocalBridge, LocalRunRequest } from '../../platform/types'
import { defaultSettings } from '../defaults'
import type { EngineStart } from '../runner'
import { account } from '../testkit'
import type { RunEvent } from '../types'
import { LocalEngine } from './adapter'

function setup() {
  const started: LocalRunRequest[] = []
  let tell: (runId: string, e: RunEvent) => void = () => undefined
  const bridge = {
    onEvent: (cb: typeof tell) => void (tell = cb),
    onToolCall: () => undefined,
    start: async (req: LocalRunRequest) => (started.push(req), 'started' as const),
    steer: () => undefined,
    stop: () => undefined,
    approve: () => undefined,
  } as unknown as LocalBridge
  const clock = { now: Date.parse('2026-12-28T09:00:00Z') }
  const engine = new LocalEngine(bridge, { settings: () => ({ ...defaultSettings('de'), timezone: 'Europe/Vienna' }), connectors: () => [], ready: () => true, now: () => clock.now })
  const start = async (over: Partial<EngineStart>) => {
    await engine.start({ jobId: 'j', kind: 'chat', title: '', account: account({ id: 'pro' }), secret: null, prompt: 'Hallo', budgetUsd: 1, system: 'SYSTEM', model: 'm', effort: 'medium', permission: 'auto', threadId: 'main', origin: 'pc', createdAt: 1, gear: 'lean', ...over }, () => undefined, async () => '')
    return started.at(-1)!
  }
  return { start, clock, tell: (e: RunEvent) => tell(started.at(-1)!.runId, e) }
}

describe('local engine', () => {
  it('tells Claude the time with every message, apart from what the person wrote', async () => {
    const { start, clock } = setup()
    expect((await start({})).prompt).toBe('<ensemble>\nJetzt ist Montag, 28. Dezember 2026 um 10:00.\n</ensemble>\n\nHallo')
    clock.now += 5 * 60_000
    expect((await start({ prompt: 'Und jetzt?' })).prompt).toContain('10:05')
  })

  it('passes a command of Claude Code on as it was typed', async () => {
    const { start } = setup()
    expect((await start({ prompt: '/lebenslauf für die Bäckerei', state: 'PLAN' })).prompt).toBe('/lebenslauf für die Bäckerei')
    expect((await start({ prompt: '/home/alex/notiz.txt lesen' })).prompt).toMatch(/^<ensemble>/)
  })

  it('says how much a session may bring along', async () => {
    const { start } = setup()
    expect((await start({ gear: 'links' })).gear).toBe('links')
  })

  it('sends the plan once per conversation and again when it changed', async () => {
    const { start, tell } = setup()
    expect((await start({ state: 'PLAN A' })).prompt).toMatch(/Jetzt ist .*\n\nPLAN A\n<\/ensemble>\n\nHallo$/)
    tell({ type: 'session', sessionId: 's1' })
    expect((await start({ state: 'PLAN A', resume: 's1' })).prompt).not.toContain('PLAN A')
    tell({ type: 'session', sessionId: 's1' })
    expect((await start({ resume: 's1' })).prompt).not.toContain('PLAN')
    tell({ type: 'session', sessionId: 's1' })
    expect((await start({ state: 'PLAN B', resume: 's1' })).prompt).toContain('PLAN B')
    tell({ type: 'session', sessionId: 's1' })
    expect((await start({ state: 'PLAN B', resume: 's2' })).prompt).toContain('PLAN B')
    expect((await start({ state: 'PLAN B' })).prompt).toContain('PLAN B')
  })
})
