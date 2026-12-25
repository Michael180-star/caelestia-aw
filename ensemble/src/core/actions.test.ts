import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { createStore } from 'idb-keyval'
import { initialState, store } from './store'
import { appendMessage, createChannel, createTask, patchSettings, patchTask, upsertThread } from './actions'
import { loadPersisted, persistChanges } from './persist'
import { paths } from './sync/docs'

beforeEach(() => store.set(initialState(), true))

describe('actions', () => {
  it('marks the message day chunk dirty', () => {
    const m = appendMessage({ threadId: 'main', role: 'user', text: 'Hallo' })
    expect(store.get().dirty).toEqual([paths.messages('main', m.createdAt)])
  })

  it('messages for a deleted channel land in the main thread', () => {
    const channel = createChannel('Umzug')
    expect(appendMessage({ threadId: channel.id, role: 'assistant', text: 'Erledigt' }).threadId).toBe(channel.id)
    upsertThread({ ...channel, deletedAt: Date.now() })
    expect(appendMessage({ threadId: channel.id, role: 'assistant', text: 'Noch was' }).threadId).toBe('main')
  })

  it('task patches bump updatedAt and mark the task dirty', async () => {
    const t = createTask({ title: 'Steuer', goal: 'Belege sortieren' })
    await new Promise((r) => setTimeout(r, 2))
    patchTask(t.id, { status: 'running' })
    const saved = store.get().tasks[t.id]
    expect(saved.status).toBe('running')
    expect(saved.updatedAt).toBeGreaterThan(t.updatedAt)
    expect(store.get().dirty).toContain(paths.task(t.id))
  })

  it('persist round-trips through indexeddb', async () => {
    const db = createStore('test', 'kv')
    const stop = persistChanges(db, 1)
    createTask({ id: 't1', title: 'A', goal: 'B' })
    stop()
    await new Promise((r) => setTimeout(r, 20))
    store.set(initialState(), true)
    await loadPersisted(db)
    expect(store.get().tasks.t1.title).toBe('A')
  })
})

describe('settings', () => {
  it('a change that only concerns this device does not outrank what another one changed', () => {
    store.set({ ...initialState(), dirty: [] }, true)
    const before = store.get().settings.updatedAt
    patchSettings({ theme: 'light', cheered: '2026-12-28' })
    expect(store.get()).toMatchObject({ dirty: [], settings: { theme: 'light', cheered: '2026-12-28', updatedAt: before } })
    patchSettings({ theme: 'dark', instructions: 'Kurz' })
    expect(store.get().dirty).toEqual([paths.settings])
    expect(store.get().settings.updatedAt).toBeGreaterThan(before)
  })
})
