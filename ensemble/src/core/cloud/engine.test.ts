import { describe, expect, it } from 'vitest'
import { account } from '../testkit'
import type { EngineStart } from '../runner'
import { CloudEngine } from './engine'
import type { CloudHub, DispatchRequest } from './hub'

const start = (over: Partial<EngineStart> = {}): EngineStart => ({
  jobId: 'j1', kind: 'chat', title: '', account: account({ id: 'pro' }), secret: null, prompt: 'Was steht heute an?', budgetUsd: 1, system: 'SYSTEM', model: 'm', effort: 'medium', permission: 'auto', threadId: 'main', origin: 'phone', createdAt: 1, gear: 'links', ...over,
})

describe('cloud engine', () => {
  it('hands the hub the job with its state, what it needs and how long the run stays open', async () => {
    const sent: DispatchRequest[] = []
    const hub = { ready: () => true, dispatch: async (req: DispatchRequest) => (sent.push(req), { run: 'r1', url: null, fired: true }) } as unknown as CloudHub
    await new CloudEngine(hub, () => 45).start(start({ state: 'PLAN' }), () => undefined)
    expect(sent[0]).toMatchObject({ gear: 'links', keepAliveMin: 45, job: { id: 'j1', state: 'PLAN', system: 'SYSTEM' } })
    await new CloudEngine(hub, () => 45).start(start(), () => undefined)
    expect('state' in JSON.parse(JSON.stringify(sent[1].job))).toBe(false)
  })
})
