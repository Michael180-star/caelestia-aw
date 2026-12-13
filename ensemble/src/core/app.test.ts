import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clear, createStore } from 'idb-keyval'
import { Ensemble, type AppText } from './app'
import { initialState, store } from './store'
import { defaultSettings } from './defaults'
import { deploymentSpec } from './cloud/routines'
import { FakeAnthropic } from './cloud/fakeServer'
import type { Platform } from '../platform/types'
import type { Routine } from './types'
import { account, spend, usage } from './testkit'
import { spentToday } from './limits'

const HOUR = 3_600_000
const now = new Date('2026-12-11T10:00:00').getTime()
const NAMES: Record<string, string> = { mainThread: 'Ensemble', brief: 'Morgen-Brief', checkin: 'Check-in' }
const text: AppText = (key) => NAMES[key] ?? key
const ids = { accountId: 'home', agentId: 'agent_1', environmentId: 'env_1', memoryStoreId: 'mem_1', syncStoreId: 'sync_1' }
const settings = { ...defaultSettings('de'), onboarded: true, notify: { 'needs-you': false, done: false, brief: false, checkin: false, limit: false } }

function platform(api?: FakeAnthropic, secrets: Record<string, string> = { home: 'sk-test' }): Platform {
  return {
    kind: 'desktop',
    name: 'PC',
    fetch: api?.fetch ?? fetch,
    secrets: { get: async (k) => secrets[k] ?? null, set: async (k, v) => void (secrets[k] = v), remove: async (k) => void delete secrets[k] },
    notify: async () => undefined,
    openExternal: async () => undefined,
    saveFile: async () => null,
    onResume: () => () => undefined,
  }
}

function routine(id: string, over: Partial<Routine>): Routine {
  return { id, title: id, prompt: 'tu was', schedule: { type: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, runOn: 'pc', enabled: true, threadId: 'main', lastRunAt: null, createdAt: now - 2 * 24 * HOUR, updatedAt: now, ...over }
}

let app: Ensemble | null = null

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  await clear(createStore('ensemble', 'kv'))
  store.set({ ...initialState(), settings }, true)
})

afterEach(() => {
  app?.stop()
  app = null
  vi.useRealTimers()
})

describe('app', () => {
  it('runs a due pc routine once, disables a fired one-off and skips slots older than a day', async () => {
    store.set({
      routines: {
        daily: routine('daily', {}),
        once: routine('once', { schedule: { type: 'once', at: now - HOUR } }),
        stale: routine('stale', { schedule: { type: 'once', at: now - 30 * HOUR } }),
      },
    })
    app = new Ensemble(platform(), text)
    await app.start()
    app.tick()
    const fired = Object.values(store.get().jobs).map((j) => j.routineId)
    expect(fired.sort()).toEqual(['daily', 'once'])
    expect(store.get().routines.once.enabled).toBe(false)
    expect(store.get().routines.stale.lastRunAt).toBeNull()
  })

  it('delivers a finished cloud run once, with its brief tasks, and only on the device that claims it', async () => {
    const cloudRoutine = routine('brief', { builtin: 'brief', runOn: 'cloud', deploymentId: 'dep_1' })
    cloudRoutine.deployed = (await deploymentSpec(cloudRoutine, ids, { ...settings, onboarded: false })).hash
    const reply = 'Guten Morgen!\n\n```ensemble-tasks\n[{"title":"Steuer","goal":"Belege sortieren","status":"needs-you"}]\n```'
    let claims = 0
    const api = cloudApi()
      .on('POST', '/v1/memory_stores/:id/memories', (body) => {
        const path = (body as { path: string }).path
        if (path.startsWith('/claims/') && claims++ > 0) return new Response(JSON.stringify({ type: 'error', error: { type: 'conflict' } }), { status: 409 })
        return { id: `m-${path}`, type: 'memory', path, content_sha256: 'sha' }
      })
      .on('GET', '/v1/deployment_runs', () => ({ data: [{ id: 'run_1', deployment_id: 'dep_1', session_id: 'sesn_9', created_at: new Date(now - HOUR).toISOString(), error: null }], next_page: null }))
      .on('GET', '/v1/sessions/:id', () => ({ id: 'sesn_9', status: 'idle', usage: { list_cost: { amount: '37', currency: 'USD' } } }))
      .on('GET', '/v1/sessions/:id/events', () => ({ data: [{ id: 'e1', type: 'agent.message', content: [{ type: 'text', text: reply }], processed_at: new Date(now).toISOString() }], next_page: null }))
      .on('GET', '/v1/files', () => ({ data: [{ id: 'file_9', filename: 'steuer.pdf', downloadable: true }], has_more: false }))
    store.set({ cloud: ids, routines: { brief: cloudRoutine }, runsCheckedAt: now - 2 * HOUR, settings: { ...settings, onboarded: false } })

    app = new Ensemble(platform(api), text)
    await app.start()
    await app.sync()
    await app.sync()

    const delivered = Object.values(store.get().messages).filter((m) => m.kind === 'brief')
    expect(delivered).toHaveLength(1)
    expect(delivered[0]).toMatchObject({ id: 'msg-run-run_1', text: 'Guten Morgen!', taskRefs: ['run-run_1-0'] })
    expect(store.get().tasks['run-run_1-0']).toMatchObject({ title: 'Steuer', status: 'needs-you', routineId: 'brief' })
    expect(store.get().runsCheckedAt).toBe(now - HOUR)
    expect(store.get().syncStatus).toBe('idle')
    expect(spentToday(store.get().usage.home, now)).toBeCloseTo(0.37)
    expect(Object.values(store.get().outputs)).toMatchObject([{ name: 'steuer.pdf', kind: 'document', where: { type: 'cloud', fileId: 'file_9', sessionId: 'sesn_9' } }])
  })

  it('an account added again on a second device folds into the original one', async () => {
    store.set({
      accounts: [account({ id: 'old', kind: 'api', fingerprint: 'fp', createdAt: now - 9 * HOUR }), account({ id: 'new', kind: 'api', fingerprint: 'fp', createdAt: now })],
      usage: { new: usage({ spend: { phone: spend('2026-12-11', 0.5) } }) },
      cloud: { ...ids, accountId: 'new' },
    })
    const secrets: Record<string, string> = { new: 'sk-test' }
    app = new Ensemble(platform(cloudApi(), secrets), text)
    await app.start()
    await app.sync()
    expect(store.get().accounts.find((a) => a.id === 'new')?.deletedAt).toBeTruthy()
    expect(store.get().cloud?.accountId).toBe('old')
    expect(secrets).toEqual({ old: 'sk-test' })
    expect(store.get().secrets).toMatchObject({ old: true, new: false })
    expect(spentToday(store.get().usage.old, now)).toBe(0.5)
  })
})

function cloudApi() {
  return new FakeAnthropic()
    .on('GET', '/v1/memory_stores/:id/memories', () => ({ data: [], next_page: null }))
    .on('POST', '/v1/memory_stores/:id/memories', (body) => ({ id: `m-${(body as { path: string }).path}`, type: 'memory', path: (body as { path: string }).path, content_sha256: 'sha' }))
    .on('GET', '/v1/agents', () => ({ data: [{ id: 'agent_1', metadata: { app: 'ensemble' }, archived_at: null }], next_page: null }))
    .on('GET', '/v1/agents/:id', () => ({ id: 'agent_1', metadata: { app: 'ensemble', config: 'old' } }))
    .on('POST', '/v1/agents/:id', () => ({ id: 'agent_1' }))
    .on('GET', '/v1/environments', () => ({ data: [{ id: 'env_1', name: 'ensemble', archived_at: null }], next_page: null }))
    .on('GET', '/v1/memory_stores', () => ({
      data: [
        { id: 'mem_1', name: 'ensemble-gedaechtnis', archived_at: null },
        { id: 'sync_1', name: 'ensemble-sync', archived_at: null },
      ],
      next_page: null,
    }))
    .on('GET', '/v1/deployment_runs', () => ({ data: [], next_page: null }))
}
