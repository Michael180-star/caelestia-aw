import { describe, expect, it } from 'vitest'
import { ConflictError, syncStore, type MemoryApi, type RemoteItem, type SyncHost } from './engine'
import type { SyncedRef } from '../store'

const sha = (s: string) => `sha:${s.length}:${s}`

class FakeStore implements MemoryApi {
  docs = new Map<string, RemoteItem & { content: string }>()
  calls: string[] = []
  nextConflict = false
  private n = 0
  async list() {
    this.calls.push('list')
    return [...this.docs.values()].map(({ id, path, sha }) => ({ id, path, sha }))
  }
  async get(_s: string, id: string) {
    this.calls.push(`get ${id}`)
    return this.docs.get(id)!
  }
  async create(_s: string, path: string, content: string) {
    const existing = [...this.docs.values()].find((d) => d.path === path)
    if (existing) throw new ConflictError(existing.id)
    const doc = { id: `m${++this.n}`, path, sha: sha(content), content }
    this.docs.set(doc.id, doc)
    return doc
  }
  async update(_s: string, id: string, content: string, expected: string) {
    const doc = this.docs.get(id)!
    if (this.nextConflict || doc.sha !== expected) {
      this.nextConflict = false
      throw new ConflictError(null)
    }
    Object.assign(doc, { content, sha: sha(content) })
    return doc
  }
  async remove(_s: string, id: string) {
    this.docs.delete(id)
  }
  write(path: string, content: string) {
    const doc = [...this.docs.values()].find((d) => d.path === path)
    if (doc) Object.assign(doc, { content, sha: sha(content) })
    else this.docs.set(`m${++this.n}`, { id: `m${this.n}`, path, sha: sha(content), content })
  }
}

function host(local: Record<string, string[]>) {
  const state = { synced: {} as Record<string, SyncedRef>, dirty: Object.keys(local), removedKeys: [] as string[] }
  const h: SyncHost = {
    synced: () => state.synced,
    dirty: () => state.dirty,
    build: (k) => (local[k] ? JSON.stringify([...local[k]].sort()) : null),
    apply: (k, c) => (local[k] = [...new Set([...(local[k] ?? []), ...(JSON.parse(c) as string[])])]),
    removed: (k) => state.removedKeys.push(k),
    markSynced: (k, ref, pushed) => {
      if (ref) state.synced[k] = ref
      else delete state.synced[k]
      if (pushed === null || (pushed !== undefined && h.build(k) === pushed)) state.dirty = state.dirty.filter((d) => d !== k)
    },
  }
  return { h, state }
}

const binding = { storeId: 's', key: (p: string) => p, path: (k: string) => k }

describe('sync engine', () => {
  it('pushes dirty docs and does not refetch its own write', async () => {
    const api = new FakeStore()
    const { h, state } = host({ '/a.json': ['x'] })
    await syncStore(api, h, binding)
    expect(state.dirty).toEqual([])
    api.calls = []
    await syncStore(api, h, binding)
    expect(api.calls).toEqual(['list'])
  })

  it('409 on update triggers merge and retry', async () => {
    const api = new FakeStore()
    const pc = host({ '/m.json': ['pc'] })
    await syncStore(api, pc.h, binding)
    api.write('/m.json', JSON.stringify(['phone']))
    pc.state.dirty = ['/m.json']
    const local: string[] = ['pc', 'pc2']
    pc.h.build = () => JSON.stringify(local)
    pc.h.apply = (_k, c) => local.push(...(JSON.parse(c) as string[]).filter((x) => !local.includes(x)))
    api.nextConflict = true
    await syncStore(api, pc.h, binding)
    expect(JSON.parse([...api.docs.values()][0].content).sort()).toEqual(['pc', 'pc2', 'phone'])
  })

  it('create on an occupied path merges into the existing doc', async () => {
    const api = new FakeStore()
    api.write('/t.json', JSON.stringify(['remote']))
    const { h } = host({ '/t.json': ['local'] })
    h.synced = () => ({})
    await syncStore(api, h, binding)
    expect(JSON.parse([...api.docs.values()][0].content)).toEqual(['local', 'remote'])
  })

  it('remote deletion is reported', async () => {
    const api = new FakeStore()
    const { h, state } = host({ '/relay/j.json': ['job'] })
    await syncStore(api, h, binding)
    api.docs.clear()
    await syncStore(api, h, binding)
    expect(state.removedKeys).toEqual(['/relay/j.json'])
  })

  it('keeps a key dirty when it changed during the push', async () => {
    const api = new FakeStore()
    const local = { '/a.json': ['x'] }
    const { h, state } = host(local)
    const original = api.create.bind(api)
    api.create = async (...args) => {
      const res = await original(...args)
      local['/a.json'].push('y')
      return res
    }
    await syncStore(api, h, binding)
    expect(state.dirty).toEqual(['/a.json'])
  })
})
