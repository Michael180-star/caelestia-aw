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
  key: (path: string) => string | null
  path: (key: string) => string | null
  keepBase?: boolean
  expired?: (path: string) => boolean
}

export async function syncStore(api: MemoryApi, host: SyncHost, b: StoreBinding): Promise<void> {
  const remote = await api.list(b.storeId)
  const seen = new Set<string>()
  const errors: unknown[] = []
  const attempt = (step: () => Promise<void>) => step().catch((e: unknown) => void errors.push(e))
  for (const item of remote) {
    if (b.expired?.(item.path)) {
      await attempt(() => api.remove(b.storeId, item.id))
      continue
    }
    const key = b.key(item.path)
    if (key === null) continue
    seen.add(key)
    if (host.synced()[key]?.sha === item.sha) continue
    await attempt(async () => {
      const full = await api.get(b.storeId, item.id)
      host.apply(key, full.content)
      host.markSynced(key, ref(b, full, full.content))
    })
  }
  for (const key of Object.keys(host.synced())) {
    if (b.path(key) !== null && !seen.has(key)) {
      host.markSynced(key, null)
      host.removed(key)
    }
  }
  for (const key of host.dirty()) {
    const path = b.path(key)
    if (path !== null) await attempt(() => push(api, host, b, key, path))
  }
  if (errors.length) throw errors[0]
}

function ref(b: StoreBinding, item: RemoteItem, content: string): SyncedRef {
  return b.keepBase ? { id: item.id, sha: item.sha, base: content } : { id: item.id, sha: item.sha }
}

async function push(api: MemoryApi, host: SyncHost, b: StoreBinding, key: string, path: string): Promise<void> {
  const content = host.build(key)
  const known = host.synced()[key]
  if (content === null) {
    if (known) await api.remove(b.storeId, known.id)
    host.markSynced(key, null, null)
    return
  }
  try {
    const res = known ? await api.update(b.storeId, known.id, content, known.sha) : await api.create(b.storeId, path, content)
    host.markSynced(key, ref(b, res, content), content)
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e
    const id = e.memoryId ?? known?.id
    if (!id) throw e
    const full = await api.get(b.storeId, id)
    host.apply(key, full.content)
    const merged = host.build(key) ?? full.content
    const res = await api.update(b.storeId, id, merged, full.sha)
    host.markSynced(key, ref(b, res, merged), merged)
  }
}
