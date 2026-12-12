import type { SyncedRef } from '../store'

export interface RemoteItem {
  id: string
  path: string
  sha: string
}

export class ConflictError extends Error {
  constructor(readonly memoryId: string | null) {
    super('conflict')
  }
}

export interface MemoryApi {
  list(storeId: string): Promise<RemoteItem[]>
  get(storeId: string, id: string): Promise<RemoteItem & { content: string }>
  create(storeId: string, path: string, content: string): Promise<RemoteItem>
  update(storeId: string, id: string, content: string, sha: string): Promise<RemoteItem>
  remove(storeId: string, id: string): Promise<void>
}

export interface SyncHost {
  synced(): Record<string, SyncedRef>
  dirty(): string[]
  build(key: string): string | null
  apply(key: string, content: string): void
  removed(key: string): void
  markSynced(key: string, ref: SyncedRef | null, pushed?: string | null): void
}

export interface StoreBinding {
  storeId: string
  key: (path: string) => string
  path: (key: string) => string | null
}

export async function syncStore(api: MemoryApi, host: SyncHost, b: StoreBinding): Promise<void> {
  const remote = await api.list(b.storeId)
  const seen = new Set<string>()
  for (const item of remote) {
    const key = b.key(item.path)
    seen.add(key)
    if (host.synced()[key]?.sha === item.sha) continue
    const full = await api.get(b.storeId, item.id)
    host.apply(key, full.content)
    host.markSynced(key, { id: full.id, sha: full.sha })
  }
  for (const key of Object.keys(host.synced())) {
    if (b.path(key) !== null && !seen.has(key)) {
      host.markSynced(key, null)
      host.removed(key)
    }
  }
  for (const key of host.dirty()) {
    const path = b.path(key)
    if (path === null) continue
    await push(api, host, b.storeId, key, path)
  }
}

async function push(api: MemoryApi, host: SyncHost, storeId: string, key: string, path: string): Promise<void> {
  const content = host.build(key)
  const known = host.synced()[key]
  if (content === null) {
    if (known) await api.remove(storeId, known.id).catch(() => undefined)
    host.markSynced(key, null, null)
    return
  }
  try {
    const res = known ? await api.update(storeId, known.id, content, known.sha) : await api.create(storeId, path, content)
    host.markSynced(key, { id: res.id, sha: res.sha }, content)
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e
    const id = e.memoryId ?? known?.id
    if (!id) throw e
    const full = await api.get(storeId, id)
    host.apply(key, full.content)
    const merged = host.build(key) ?? full.content
    const res = await api.update(storeId, id, merged, full.sha)
    host.markSynced(key, { id: res.id, sha: res.sha }, merged)
  }
}
