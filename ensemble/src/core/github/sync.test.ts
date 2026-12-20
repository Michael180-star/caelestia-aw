import { describe, expect, it } from 'vitest'
import type { SyncedRef } from '../store'
import type { SyncHost } from '../sync/host'
import { createGitHub } from './api'
import { FakeGitHub } from './fake'
import { RepoClosed, RepoSync } from './sync'

function device(fake: FakeGitHub, local: Record<string, string[] | null>, fetch: typeof globalThis.fetch = fake.fetch) {
  const state = { synced: {} as Record<string, SyncedRef>, dirty: Object.keys(local), removed: [] as string[] }
  const host: SyncHost = {
    synced: () => state.synced,
    dirty: () => state.dirty,
    build: (k) => (local[k] ? JSON.stringify([...local[k]].sort()) : null),
    apply: (k, c) => (local[k] = [...new Set([...(local[k] ?? []), ...(JSON.parse(c) as string[])])]),
    removed: (k) => state.removed.push(k),
    markSynced: (k, ref, pushed) => {
      if (ref) state.synced[k] = ref
      else delete state.synced[k]
      if (pushed === null || (pushed !== undefined && host.build(k) === pushed)) state.dirty = state.dirty.filter((d) => d !== k)
    },
  }
  const edit = (k: string, items: string[] | null) => {
    local[k] = items
    if (!state.dirty.includes(k)) state.dirty.push(k)
  }
  const sync = new RepoSync(createGitHub({ repo: fake.repo, token: fake.token, fetch }), host, 'main')
  return { sync, state, local, edit }
}

describe('repo sync', () => {
  it('pushes all dirty docs in one commit and does not refetch its own write', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, { '/threads.json': ['main'], '/tasks/t1.json': ['t1'], 'memory:/profil.md': ['Alex'] })
    await a.sync.pull()
    await a.sync.push()
    expect(a.state.dirty).toEqual([])
    expect(fake.history()).toEqual(['ensemble: sync', 'test'])
    expect(Object.keys(fake.files()).sort()).toEqual(['README.md', 'memory/profil.md', 'state/tasks/t1.json', 'state/threads.json'])
    expect(a.state.synced['memory:/profil.md'].base).toBe('["Alex"]')
    fake.calls = []
    await a.sync.pull()
    await a.sync.push()
    expect(fake.calls.map((c) => `${c.method} ${c.status}`)).toEqual(['GET 200'])
    fake.calls = []
    await a.sync.pull()
    expect(fake.calls.map((c) => `${c.method} ${c.status}`)).toEqual(['GET 304'])
  })

  it('a sync closed while pushing marks nothing as pushed and leaves the branch alone', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, { '/threads.json': ['main'] })
    await a.sync.pull()
    fake.beforeWrite = () => a.sync.close()
    await expect(a.sync.push()).rejects.toThrow(RepoClosed)
    expect(a.state).toMatchObject({ synced: {}, dirty: ['/threads.json'] })
    expect(fake.history()).toEqual(['test'])
    await expect(a.sync.pull()).rejects.toThrow(RepoClosed)
  })

  it('a sync closed while pulling applies nothing', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble', 'state/a.json': '["1"]', 'state/b.json': '["2"]' })
    const a = device(fake, {}, async (input, init) => {
      const res = await fake.fetch(input, init)
      if (String(input).includes('/git/blobs/')) a.sync.close()
      return res
    })
    await expect(a.sync.pull()).rejects.toThrow(RepoClosed)
    expect(a.local).toEqual({})
    expect(a.state.synced).toEqual({})
    expect(fake.calls.filter((c) => c.path.includes('/git/blobs/'))).toHaveLength(1)
  })

  it('merges when two devices push the same doc', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, { '/a.json': ['x'] })
    const b = device(fake, { '/a.json': ['y'] })
    await b.sync.pull()
    await a.sync.pull()
    await a.sync.push()
    await b.sync.push()
    expect(fake.files()['state/a.json']).toBe('["x","y"]')
    expect(b.state.dirty).toEqual([])
    await a.sync.pull()
    expect(a.local['/a.json']).toEqual(['x', 'y'])
  })

  it('walks only changed folders and applies removals', async () => {
    const fake = new FakeGitHub({ 'state/a.json': '["1"]', 'state/messages/main/2026-12-19.json': '["m"]', 'memory/profil.md': '["p"]' })
    const a = device(fake, {})
    await a.sync.pull()
    expect(a.local).toEqual({ '/a.json': ['1'], '/messages/main/2026-12-19.json': ['m'], 'memory:/profil.md': ['p'] })
    fake.write({ 'state/a.json': null, 'state/b.json': '["2"]' })
    fake.calls = []
    await a.sync.pull()
    expect(a.state.removed).toEqual(['/a.json'])
    expect(a.local['/b.json']).toEqual(['2'])
    const trees = fake.calls.filter((c) => c.path.startsWith('/git/trees/'))
    expect(trees).toHaveLength(2)
  })

  it('deletes a doc that became empty and keeps the old head when a blob fails', async () => {
    const fake = new FakeGitHub({ 'state/a.json': '["1"]' })
    const a = device(fake, {})
    await a.sync.pull()
    a.edit('/a.json', null)
    await a.sync.push()
    expect(fake.files()['state/a.json']).toBeUndefined()
    fake.write({ 'state/c.json': '["3"]' })
    fake.failures.push({ method: 'GET', path: /^\/git\/blobs\//, status: 500 })
    await expect(a.sync.pull()).rejects.toThrow()
    await a.sync.pull()
    expect(a.local['/c.json']).toEqual(['3'])
  })

  it('claims once per key and expires old claims', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, {})
    const b = device(fake, {})
    const at = Date.parse('2026-12-19T08:00:00Z')
    expect(await a.sync.claim('routine-brief-1', at, 'dev-a')).toBe(true)
    expect(await b.sync.claim('routine-brief-1', at, 'dev-b')).toBe(false)
    expect(await a.sync.claim('routine-brief-1', at, 'dev-a')).toBe(true)
    await a.sync.claim('old', at - 20 * 86_400_000, 'dev-a')
    await a.sync.expireClaims(at)
    expect(Object.keys(fake.files()).filter((p) => p.startsWith('claims/'))).toEqual(['claims/2026-12-19/routine-brief-1.json'])
  })

  it('retries a claim after a concurrent write', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, {})
    fake.failures.push({ method: 'PUT', path: /^\/contents\/claims\//, status: 409 })
    expect(await a.sync.claim('job-1', Date.now(), 'dev-a')).toBe(true)
  })

  it('commits arbitrary files on top of the latest head', async () => {
    const fake = new FakeGitHub({ 'README.md': 'Ensemble' })
    const a = device(fake, {})
    await a.sync.pull()
    fake.write({ 'state/x.json': '["x"]' })
    await a.sync.commit([{ path: 'cloud/inbox/r1/j1.json', content: '{}' }], 'ensemble: cloud')
    expect(fake.files()).toMatchObject({ 'state/x.json': '["x"]', 'cloud/inbox/r1/j1.json': '{}' })
    expect(a.local['/x.json']).toEqual(['x'])
  })
})
