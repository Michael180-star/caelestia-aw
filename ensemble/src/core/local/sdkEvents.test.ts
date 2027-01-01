import { describe, expect, it } from 'vitest'
import { mapSdkMessage, newSdkState } from './sdkEvents'

const now = 5
describe('sdk events', () => {
  it('init yields session', () => {
    expect(mapSdkMessage({ type: 'system', subtype: 'init', session_id: 'abc' }, newSdkState(), now)).toEqual([{ type: 'session', sessionId: 'abc' }])
  })

  it('assistant text and tool use', () => {
    const s = newSdkState()
    const out = mapSdkMessage(
      { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'Ich schau nach.' }, { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'git status' } }] } },
      s,
      now,
    )
    expect(out).toEqual([
      { type: 'text', text: 'Ich schau nach.' },
      { type: 'activity', activity: { id: 'tu1', label: 'bash', detail: 'git status', status: 'running', at: now } },
    ])
    expect(mapSdkMessage({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', is_error: true }] } }, s, now)).toEqual([
      { type: 'activity', activity: { id: 'tu1', label: '', status: 'error', at: now } },
    ])
  })

  it('does not show how Claude looks up its own tools', () => {
    const s = newSdkState()
    const look = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'ToolSearch', input: { query: 'select:mcp__ensemble__create_routine' } }] } }
    expect(mapSdkMessage(look, s, 1)).toEqual([])
    expect(mapSdkMessage({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } }, s, 1)).toEqual([])
  })

  it('subagent output stays out of the chat', () => {
    expect(mapSdkMessage({ type: 'assistant', parent_tool_use_id: 'x', message: { content: [{ type: 'text', text: 'intern' }] } }, newSdkState(), now)).toEqual([])
  })

  it('stream_event text_delta yields delta', () => {
    expect(mapSdkMessage({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hal' } } }, newSdkState(), now)).toEqual([{ type: 'text', text: 'Hal', delta: true }])
  })

  it('result success yields cost and done', () => {
    const s = newSdkState()
    expect(mapSdkMessage({ type: 'result', subtype: 'success', total_cost_usd: 0.12, result: 'Fertig', is_error: false }, s, now)).toEqual([
      { type: 'cost', usd: 0.12 },
      { type: 'done', text: 'Fertig' },
    ])
  })

  it('says what an answer used and how big the talk has become', () => {
    const s = newSdkState()
    const call = (id: string, input: number, read: number, write: number, parent: string | null = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { id, content: [{ type: 'text', text: 'x' }], usage: { input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: 1 } } })
    for (const m of [call('m1', 3, 0, 8000), call('m1', 3, 0, 8000), call('m2', 4, 8000, 500), call('m9', 1, 0, 90_000, 'agent')]) mapSdkMessage(m, s, now)
    const result = (output: number) => ({ type: 'result', subtype: 'success', result: 'ok', usage: { input_tokens: 7, cache_read_input_tokens: 8000, cache_creation_input_tokens: 8500, output_tokens: output } })
    expect(mapSdkMessage(result(300), s, now)).toEqual([
      { type: 'tokens', use: { input: 7, cacheRead: 8000, cacheWrite: 8500, output: 300, calls: 2 }, size: 8504 },
      { type: 'done', text: 'ok' },
    ])
    mapSdkMessage(call('m3', 2, 8500, 100), s, now)
    expect(mapSdkMessage(result(20), s, now)[0]).toMatchObject({ type: 'tokens', use: { calls: 1 }, size: 8602 })
  })

  it('cost is reported as the delta of the cumulative total', () => {
    const s = newSdkState()
    mapSdkMessage({ type: 'result', subtype: 'success', total_cost_usd: 0.1, result: 'a' }, s, now)
    const [cost, done] = mapSdkMessage({ type: 'result', subtype: 'success', total_cost_usd: 0.3, result: 'b' }, s, now)
    expect(cost.type === 'cost' && cost.usd).toBeCloseTo(0.2)
    expect(done).toEqual({ type: 'done', text: 'b' })
  })

  it('a resumed session counts only what it adds to the total saved before', () => {
    const [cost] = mapSdkMessage({ type: 'result', subtype: 'success', total_cost_usd: 1.75, result: '' }, newSdkState(1.5), now)
    expect(cost.type === 'cost' && cost.usd).toBeCloseTo(0.25)
  })

  it('a session whose total started over counts the whole new total', () => {
    expect(mapSdkMessage({ type: 'result', subtype: 'success', total_cost_usd: 0.25, result: 'x' }, newSdkState(1.5), now)).toEqual([
      { type: 'cost', usd: 0.25 },
      { type: 'done', text: 'x' },
    ])
  })

  it('a reached budget pauses instead of failing', () => {
    expect(mapSdkMessage({ type: 'result', subtype: 'error_max_budget_usd', total_cost_usd: 0, is_error: true }, newSdkState(), now)).toEqual([{ type: 'budget' }])
  })

  it('rate limit event and rate limit error yield limit-hit with the last reset', () => {
    const s = newSdkState()
    const resetsAt = 1_800_000_000
    expect(mapSdkMessage({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt } }, s, now)).toEqual([
      { type: 'rate-limit', info: { status: 'rejected', window: 'five_hour', utilization: 100, resetsAt: resetsAt * 1000 } },
    ])
    expect(mapSdkMessage({ type: 'assistant', error: 'rate_limit', message: { content: [] } }, s, now)).toEqual([{ type: 'limit-hit', resetsAt: resetsAt * 1000 }])
  })

  it('auth errors name the account problem and keep the readable text', () => {
    const raw = { type: 'assistant', error: 'authentication_failed', message: { content: [{ type: 'text', text: 'Not logged in · Please run /login' }] } }
    expect(mapSdkMessage(raw, newSdkState(), now)).toEqual([{ type: 'error', message: 'Not logged in · Please run /login', account: 'authentication_failed' }])
  })
})
