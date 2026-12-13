import { describe, expect, it } from 'vitest'
import { finishedRuns, syncDeployment } from './routines'
import { claim, cloudClient } from './client'
import { FakeAnthropic } from './fakeServer'
import { defaultSettings } from '../defaults'
import type { Routine } from '../types'

const ids = { accountId: 'home', agentId: 'agent_1', environmentId: 'env_1', memoryStoreId: 'mem_1', syncStoreId: 'sync_1' }
const settings = { ...defaultSettings('de'), onboarded: true }
const now = new Date('2026-12-11T10:00:00Z').getTime()
const HOUR = 3_600_000

function routine(over: Partial<Routine> = {}): Routine {
  return { id: 'r1', title: 'Wochenbericht', prompt: 'Fass die Woche zusammen', schedule: { type: 'daily', time: '09:00', days: [1] }, runOn: 'cloud', enabled: true, threadId: 'main', lastRunAt: null, createdAt: now, updatedAt: now, ...over }
}

const missing = () => new Response(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'gone' } }), { status: 404, headers: { 'content-type': 'application/json' } })

describe('cloud routines', () => {
  it('a deployment that was deleted on the server is created again', async () => {
    const api = new FakeAnthropic()
      .on('POST', '/v1/deployments/:id', missing)
      .on('POST', '/v1/deployments', () => ({ id: 'dep_new' }))
      .on('GET', '/v1/deployments/:id', () => ({ id: 'dep_new', status: 'active' }))
    const change = await syncDeployment(cloudClient('sk', api.fetch), ids, routine({ deploymentId: 'dep_gone' }), settings)
    expect(change).toMatchObject({ routineId: 'r1', deploymentId: 'dep_new' })
  })

  it('a one-off routine long past its time is paused instead of firing again next year', async () => {
    const api = new FakeAnthropic()
      .on('POST', '/v1/deployments/:id', () => ({ id: 'dep_1' }))
      .on('GET', '/v1/deployments/:id', () => ({ id: 'dep_1', status: 'active' }))
      .on('POST', '/v1/deployments/:id/pause', () => ({ id: 'dep_1', status: 'paused' }))
    const client = cloudClient('sk', api.fetch)
    const once = (at: number) => routine({ deploymentId: 'dep_1', schedule: { type: 'once', at } })
    await syncDeployment(client, ids, once(now - 10 * 60_000), settings, now)
    expect(api.calls.some((c) => c.path.endsWith('/pause'))).toBe(false)
    await syncDeployment(client, ids, once(now - 2 * HOUR), settings, now)
    expect(api.calls.some((c) => c.path.endsWith('/pause'))).toBe(true)
  })

  it('a run that hangs for hours no longer holds back the newer ones', async () => {
    const run = (id: string, age: number) => ({ id, deployment_id: 'dep_1', session_id: `sesn_${id}`, created_at: new Date(now - age).toISOString(), error: null })
    const api = new FakeAnthropic()
      .on('GET', '/v1/deployment_runs', () => ({ data: [run('old', 8 * HOUR), run('new', HOUR)], next_page: null }))
      .on('GET', '/v1/sessions/:id', () => ({ status: 'running' }))
    const { runs, oldestPending } = await finishedRuns(cloudClient('sk', api.fetch), [routine({ deploymentId: 'dep_1' })], now - 10 * HOUR, now)
    expect(runs).toEqual([])
    expect(oldestPending).toBe(now - HOUR)
  })

  it('a run that never started reports the reason the API gives', async () => {
    const failed = { id: 'run_1', deployment_id: 'dep_1', session_id: null, created_at: new Date(now - HOUR).toISOString(), error: { type: 'vault_not_found_error', message: 'Vault vlt_1 was not found.' } }
    const silent = { ...failed, id: 'run_2', error: null }
    const api = new FakeAnthropic().on('GET', '/v1/deployment_runs', () => ({ data: [failed, silent], next_page: null }))
    const { runs } = await finishedRuns(cloudClient('sk', api.fetch), [routine({ deploymentId: 'dep_1' })], now - 10 * HOUR, now)
    expect(runs.map((r) => r.error)).toEqual(['Vault vlt_1 was not found.', ''])
  })

  it('a claim is won once and stays with the device that won it', async () => {
    const docs = new Map<string, { id: string; content: string }>()
    const api = new FakeAnthropic()
      .on('POST', '/v1/memory_stores/:id/memories', (body) => {
        const { path, content } = body as { path: string; content: string }
        const held = docs.get(path)
        if (held) return new Response(JSON.stringify({ type: 'error', error: { type: 'conflict_error', message: 'taken', conflicting_memory_id: held.id } }), { status: 409, headers: { 'content-type': 'application/json' } })
        docs.set(path, { id: `mem_${docs.size + 1}`, content })
        return { id: docs.get(path)!.id, type: 'memory', path, content_sha256: 'x' }
      })
      .on('GET', '/v1/memory_stores/:id/memories/:mid', (_, url) => {
        const id = url.pathname.split('/').pop()
        return { id, type: 'memory', path: '/claims/x', content: [...docs.values()].find((d) => d.id === id)!.content, content_sha256: 'x' }
      })
    const client = cloudClient('sk', api.fetch)
    const path = '/claims/2026-12-11/job-j1.json'
    expect(await claim(client, 'sync_1', path, 'pc')).toBe(true)
    expect(await claim(client, 'sync_1', path, 'pc')).toBe(true)
    expect(await claim(client, 'sync_1', path, 'phone')).toBe(false)
  })
})
