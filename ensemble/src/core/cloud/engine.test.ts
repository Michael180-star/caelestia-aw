import { describe, expect, it } from 'vitest'
import { CloudEngine } from './engine'
import { SessionGone, type EngineStart } from '../runner'
import { ensureCloud } from './setup'
import { cloudClient } from './client'
import { FakeAnthropic } from './fakeServer'
import { defaultSettings } from '../defaults'
import { account } from '../testkit'
import type { RunEvent } from '../types'

const ids = { accountId: 'home', agentId: 'agent_1', environmentId: 'env_1', memoryStoreId: 'mem_1', syncStoreId: 'sync_1' }
const settings = defaultSettings('de')
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms))

function scriptedSession(api: FakeAnthropic, events: Record<string, unknown>[]) {
  let served = false
  api
    .on('POST', '/v1/sessions', () => ({ id: 'sesn_1', type: 'session', status: 'idle' }))
    .on('POST', '/v1/sessions/:id/events', () => ({ data: [] }))
    .on('GET', '/v1/sessions/:id/events', () => {
      const data = served ? [] : events.map((e, i) => ({ processed_at: `2026-12-11T10:00:0${i}Z`, ...e }))
      served = true
      return { data, next_page: null }
    })
    .on('GET', '/v1/files', () => ({ data: [{ id: 'file_1', filename: 'bericht.md', downloadable: true }], has_more: false }))
}

describe('cloud engine', () => {
  it('runs app tools, reports cost, outputs and the final text', async () => {
    const api = new FakeAnthropic()
    scriptedSession(api, [
      { id: 'e1', type: 'agent.message', content: [{ type: 'text', text: 'Mach ich.' }] },
      { id: 'e2', type: 'agent.custom_tool_use', name: 'remember', input: { fact: 'Mag Jazz', topic: 'vorlieben' }, evaluated_permission: 'allow' },
      { id: 'e3', type: 'session.usage', usage: { list_cost: { amount: '42', currency: 'USD' } } },
      { id: 'e4', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ])
    const engine = new CloudEngine({ fetch: api.fetch, ids: () => ids, settings: () => settings, knownOutputs: () => new Set(), pollMs: 5 })
    const events: RunEvent[] = []
    const calls: string[] = []
    await engine.start(
      { jobId: 'j1', account: account({ id: 'home', kind: 'api' }), secret: 'sk-test', prompt: 'Merk dir: ich mag Jazz', system: 'sys', model: settings.model, effort: 'high', permission: 'auto', threadId: 'main', budgetUsd: 5 },
      (e) => events.push(e),
      async (call) => (calls.push(call.name), 'Gemerkt.'),
    )
    await wait()
    expect(calls).toEqual(['remember'])
    expect(api.sent('/v1/sessions/sesn_1/events')).toContainEqual({ type: 'user.custom_tool_result', custom_tool_use_id: 'e2', content: [{ type: 'text', text: 'Gemerkt.' }], is_error: false })
    expect(events.find((e) => e.type === 'cost')).toEqual({ type: 'cost', usd: 0.42 })
    expect(events.find((e) => e.type === 'output')).toMatchObject({ output: { name: 'bericht.md', kind: 'document', where: { type: 'cloud', fileId: 'file_1' } } })
    expect(events.at(-1)).toEqual({ type: 'done', text: 'Mach ich.' })
    const create = api.calls.find((c) => c.method === 'POST' && c.path === '/v1/sessions')!.body as Record<string, unknown>
    expect(create).toMatchObject({ agent: { type: 'agent_with_overrides', id: 'agent_1', system: 'sys' }, environment_id: 'env_1', async_tools: { type: 'enabled' }, budget: { max_list_cost: { amount: '500' } } })
  })

  it('holds a message sent mid-turn until the turn ends, then continues', async () => {
    const api = new FakeAnthropic()
    const batches = [
      [{ id: 'e1', type: 'agent.message', content: [{ type: 'text', text: 'Erstens.' }] }],
      [{ id: 'e2', type: 'session.status_idle', stop_reason: { type: 'end_turn' } }],
      [
        { id: 'e3', type: 'agent.message', content: [{ type: 'text', text: 'Zweitens.' }] },
        { id: 'e4', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
      ],
    ]
    let poll = 0
    api
      .on('POST', '/v1/sessions', () => ({ id: 'sesn_1', type: 'session', status: 'idle' }))
      .on('POST', '/v1/sessions/:id/events', () => ({ data: [] }))
      .on('GET', '/v1/sessions/:id/events', () => ({ data: (batches[poll++] ?? []).map((e) => ({ processed_at: `2026-12-11T10:00:0${poll}Z`, ...e })), next_page: null }))
      .on('GET', '/v1/files', () => ({ data: [], has_more: false }))
    const engine = new CloudEngine({ fetch: api.fetch, ids: () => ids, settings: () => settings, knownOutputs: () => new Set(), pollMs: 5 })
    const events: RunEvent[] = []
    const run = await engine.start(
      { jobId: 'j', account: account({ id: 'home', kind: 'api' }), secret: 'sk', prompt: 'Eins', system: 's', model: settings.model, effort: 'high', permission: 'auto', threadId: 'main', budgetUsd: 5 },
      (e) => events.push(e),
      async () => '',
    )
    run.steer('Und zwei')
    await wait(80)
    const messages = api.sent('/v1/sessions/sesn_1/events').filter((e) => (e as { type: string }).type === 'user.message')
    expect(messages).toEqual([
      { type: 'user.message', content: [{ type: 'text', text: 'Eins' }] },
      { type: 'user.message', content: [{ type: 'text', text: 'Und zwei' }] },
    ])
    expect(events.filter((e) => e.type === 'done')).toEqual([{ type: 'done', text: 'Erstens.\n\nZweitens.' }])
  })

  it('never answers a denied custom tool call', async () => {
    const api = new FakeAnthropic()
    scriptedSession(api, [
      { id: 'e1', type: 'agent.custom_tool_use', name: 'notify', input: {}, evaluated_permission: 'deny' },
      { id: 'e2', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ])
    const engine = new CloudEngine({ fetch: api.fetch, ids: () => ids, settings: () => settings, knownOutputs: () => new Set(['file_1']), pollMs: 5 })
    const calls: string[] = []
    await engine.start(
      { jobId: 'j', account: account({ id: 'home', kind: 'api' }), secret: 'sk', prompt: 'x', system: 's', model: settings.model, effort: 'high', permission: 'auto', threadId: 'main', budgetUsd: 5 },
      () => undefined,
      async (c) => (calls.push(c.name), ''),
    )
    await wait()
    expect(calls).toEqual([])
  })
})

describe('cloud engine resume', () => {
  const req = (over: Partial<EngineStart>): EngineStart => ({
    jobId: 'j',
    account: account({ id: 'home', kind: 'api' }),
    secret: 'sk',
    prompt: 'Weiter bitte',
    resume: 'sesn_1',
    system: 's',
    model: settings.model,
    effort: 'high',
    permission: 'auto',
    threadId: 'main',
    budgetUsd: 5,
    ...over,
  })
  const at = (s: number) => `2026-12-11T10:00:0${s}Z`
  const message = (id: string, s: number, text: string) => ({ id, type: 'agent.message', content: [{ type: 'text', text }], processed_at: at(s) })
  const idle = (id: string, s: number) => ({ id, type: 'session.status_idle', stop_reason: { type: 'end_turn' }, processed_at: at(s) })

  function session(api: FakeAnthropic, status: Record<string, unknown>, before: Record<string, unknown>[], after: Record<string, unknown>[]) {
    let polled = 0
    return api
      .on('GET', '/v1/sessions/:id', () => ({ id: 'sesn_1', type: 'session', status: 'idle', ...status }))
      .on('POST', '/v1/sessions/:id', () => ({ id: 'sesn_1' }))
      .on('POST', '/v1/sessions/:id/events', () => ({ data: [] }))
      .on('GET', '/v1/sessions/:id/events', (_, url) => {
        if (url.searchParams.get('order') === 'desc') return { data: [...before].reverse(), next_page: null }
        return { data: polled++ ? [...before, ...after] : before, next_page: null }
      })
      .on('GET', '/v1/files', () => ({ data: [], has_more: false }))
  }

  const engine = (api: FakeAnthropic) => new CloudEngine({ fetch: api.fetch, ids: () => ids, settings: () => settings, knownOutputs: () => new Set(), pollMs: 5 })
  const userMessages = (api: FakeAnthropic) => api.sent('/v1/sessions/sesn_1/events').filter((e) => (e as { type: string }).type === 'user.message')

  it('reattaches from its checkpoint without repeating what was already handled', async () => {
    const api = new FakeAnthropic()
    const before = [message('e1', 1, 'Alt.'), { id: 'e2', type: 'agent.custom_tool_use', name: 'remember', input: { fact: 'x' }, evaluated_permission: 'allow', processed_at: at(2) }]
    const after = [{ id: 'e3', type: 'session.usage', usage: { list_cost: { amount: '30' } }, processed_at: at(3) }, message('e4', 4, 'Neu.'), idle('e5', 5)]
    session(api, { usage: { list_cost: { amount: '30' } }, budget: { type: 'limit', max_list_cost: { amount: '500', currency: 'USD' } } }, before, after)
    const events: RunEvent[] = []
    const calls: string[] = []
    await engine(api).start(req({ attach: true, checkpoint: JSON.stringify({ cursor: at(2), cents: 20 }) }), (e) => events.push(e), async (c) => (calls.push(c.name), 'ok'))
    await wait()
    expect(userMessages(api)).toEqual([])
    expect(calls).toEqual(['remember'])
    expect(events.filter((e) => e.type === 'cost')).toEqual([{ type: 'cost', usd: 0.1 }])
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', text: 'Neu.' }])
    expect(events.at(-1)).toEqual({ type: 'done', text: 'Neu.' })
  })

  it('continues an existing session with the new message and tops up a spent budget', async () => {
    const api = new FakeAnthropic()
    session(api, { usage: { list_cost: { amount: '498' } }, budget: { type: 'limit', max_list_cost: { amount: '500', currency: 'USD' } } }, [message('e1', 1, 'Alt.')], [message('e2', 2, 'Neu.'), idle('e3', 3)])
    const events: RunEvent[] = []
    await engine(api).start(req({}), (e) => events.push(e), async () => '')
    await wait()
    expect(userMessages(api)).toEqual([{ type: 'user.message', content: [{ type: 'text', text: 'Weiter bitte' }] }])
    expect(api.calls.find((c) => c.method === 'POST' && c.path === '/v1/sessions/sesn_1')?.body).toEqual({ budget: { type: 'limit', max_list_cost: { amount: '998', currency: 'USD' } } })
    expect(events.filter((e) => e.type === 'cost')).toEqual([])
    expect(events.at(-1)).toEqual({ type: 'done', text: 'Neu.' })
  })

  it('reports a session that ended or no longer exists as gone', async () => {
    const ended = new FakeAnthropic().on('GET', '/v1/sessions/:id', () => ({ id: 'sesn_1', status: 'terminated' }))
    await expect(engine(ended).start(req({}), () => undefined, async () => '')).rejects.toBeInstanceOf(SessionGone)
    await expect(engine(new FakeAnthropic()).start(req({}), () => undefined, async () => '')).rejects.toBeInstanceOf(SessionGone)
  })
})

describe('cloud setup', () => {
  it('reuses existing ids and only creates what is missing', async () => {
    const api = new FakeAnthropic()
      .on('GET', '/v1/agents', () => ({ data: [{ id: 'agent_x', metadata: { app: 'ensemble' }, archived_at: null }], next_page: null }))
      .on('GET', '/v1/agents/:id', () => ({ id: 'agent_x', metadata: { app: 'ensemble', config: 'old' } }))
      .on('POST', '/v1/agents/:id', () => ({ id: 'agent_x' }))
      .on('GET', '/v1/environments', () => ({ data: [{ id: 'env_x', name: 'ensemble', archived_at: null }], next_page: null }))
      .on('GET', '/v1/memory_stores', () => ({ data: [{ id: 'mem_x', name: 'ensemble-gedaechtnis', archived_at: null }], next_page: null }))
      .on('POST', '/v1/memory_stores', (body) => ({ id: 'sync_new', name: (body as { name: string }).name }))
    const result = await ensureCloud(cloudClient('sk', api.fetch), 'home', settings, null)
    expect(result).toEqual({ accountId: 'home', agentId: 'agent_x', environmentId: 'env_x', memoryStoreId: 'mem_x', syncStoreId: 'sync_new' })
    const posts = api.calls.filter((c) => c.method === 'POST').map((c) => c.path)
    expect(posts).toEqual(['/v1/agents/agent_x', '/v1/memory_stores'])
  })
})
