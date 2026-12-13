import { describe, expect, it } from 'vitest'
import { mapCloudEvent, newMapState } from './events'

const now = 1_000
const ev = (type: string, extra: Record<string, unknown> = {}) => ({ id: `e-${type}`, type, processed_at: '2026-12-11T10:00:00Z', ...extra })

describe('cloud events', () => {
  it('agent.message becomes text', () => {
    expect(mapCloudEvent(ev('agent.message', { content: [{ type: 'text', text: 'Hallo' }] }), newMapState(), now)).toEqual([{ type: 'text', text: 'Hallo' }])
  })

  it('tool use and result become a running then finished activity', () => {
    const s = newMapState()
    expect(mapCloudEvent(ev('agent.tool_use', { name: 'web_search', input: { query: 'Wetter Wien' }, evaluated_permission: 'allow' }), s, now)).toEqual([
      { type: 'activity', activity: { id: 'e-agent.tool_use', label: 'web_search', detail: 'Wetter Wien', status: 'running', at: now } },
    ])
    expect(mapCloudEvent(ev('agent.tool_result', { tool_use_id: 'e-agent.tool_use' }), s, now)).toEqual([
      { type: 'activity', activity: { id: 'e-agent.tool_use', label: '', status: 'done', at: now } },
    ])
  })

  it('a call that asks for permission yields an approval', () => {
    const out = mapCloudEvent(ev('agent.tool_use', { name: 'bash', input: { command: 'rm -rf build' }, evaluated_permission: 'ask' }), newMapState(), now)
    expect(out[1]).toMatchObject({ type: 'approval', approval: { id: 'e-agent.tool_use', tool: 'bash', label: 'bash', target: 'rm -rf build', state: 'pending' } })
  })

  it('session.usage reports the cost delta', () => {
    const s = newMapState(120)
    expect(mapCloudEvent(ev('session.usage', { usage: { list_cost: { amount: '170', currency: 'USD' } } }), s, now)).toEqual([{ type: 'cost', usd: 0.5 }])
    expect(mapCloudEvent(ev('session.usage', { usage: { list_cost: { amount: '170', currency: 'USD' } } }), s, now)).toEqual([])
  })

  it('idle end_turn finishes with the collected text, requires_action keeps waiting', () => {
    const s = newMapState()
    mapCloudEvent(ev('agent.message', { content: [{ type: 'text', text: 'Teil 1' }] }), s, now)
    expect(mapCloudEvent(ev('session.status_idle', { stop_reason: { type: 'requires_action', event_ids: [] } }), s, now)).toEqual([])
    expect(mapCloudEvent(ev('session.status_idle', { stop_reason: { type: 'end_turn' } }), s, now)).toEqual([{ type: 'done', text: 'Teil 1' }])
  })

  it('budget and exhausted retries are reported', () => {
    const s = newMapState()
    expect(mapCloudEvent(ev('session.status_idle', { stop_reason: { type: 'budget_reached' } }), s, now)).toEqual([{ type: 'budget' }])
    mapCloudEvent(ev('session.error', { error: { type: 'model_overloaded_error', message: 'Überlastet' } }), s, now)
    expect(mapCloudEvent(ev('session.status_idle', { stop_reason: { type: 'retries_exhausted' } }), s, now)).toEqual([{ type: 'error', message: 'Überlastet' }])
  })
})
