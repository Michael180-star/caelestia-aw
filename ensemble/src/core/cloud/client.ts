import Anthropic from '@anthropic-ai/sdk'
import { ConflictError, type MemoryApi, type RemoteItem } from '../sync/engine'

export type Client = Anthropic

export function cloudClient(apiKey: string, fetchImpl: typeof fetch): Client {
  return new Anthropic({ apiKey, fetch: fetchImpl, dangerouslyAllowBrowser: true, maxRetries: 3, timeout: 60_000 })
}

function findKey(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined
  if (key in value) return (value as Record<string, unknown>)[key]
  for (const v of Object.values(value)) {
    const found = findKey(v, key)
    if (found !== undefined) return found
  }
  return undefined
}

function conflict(e: unknown): never {
  if (e instanceof Anthropic.APIError && e.status === 409) {
    const id = findKey(e.error, 'conflicting_memory_id')
    throw new ConflictError(typeof id === 'string' && id ? id : null)
  }
  throw e
}

export const NO_RETRY = { maxRetries: 0 }

export function memoryApi(client: Client): MemoryApi {
  const memories = client.beta.memoryStores.memories
  const item = (m: { id: string; path: string; content_sha256: string }): RemoteItem => ({ id: m.id, path: m.path, sha: m.content_sha256 })
  return {
    async list(storeId) {
      const out: RemoteItem[] = []
      for await (const m of memories.list(storeId, { view: 'basic', limit: 100 })) if (m.type === 'memory') out.push(item(m))
      return out
    },
    async get(storeId, id) {
      const m = await memories.retrieve(id, { memory_store_id: storeId })
      return { ...item(m), content: m.content ?? '' }
    },
    async create(storeId, path, content) {
      return item(await memories.create(storeId, { path, content }, NO_RETRY).catch(conflict))
    },
    async update(storeId, id, content, sha) {
      return item(await memories.update(id, { memory_store_id: storeId, content, precondition: { type: 'content_sha256', content_sha256: sha } }, NO_RETRY).catch(conflict))
    },
    async remove(storeId, id) {
      await memories.delete(id, { memory_store_id: storeId }).catch((e: unknown) => {
        if (!(e instanceof Anthropic.APIError && e.status === 404)) throw e
      })
    },
  }
}

export async function claim(client: Client, storeId: string, path: string, device: string): Promise<boolean> {
  const memories = client.beta.memoryStores.memories
  try {
    await memories.create(storeId, { path, content: JSON.stringify({ device, at: Date.now() }) }, NO_RETRY)
    return true
  } catch (e) {
    if (!(e instanceof Anthropic.APIError && e.status === 409)) throw e
    const id = findKey(e.error, 'conflicting_memory_id')
    if (typeof id !== 'string' || !id) return false
    const held = await memories.retrieve(id, { memory_store_id: storeId })
    return (JSON.parse(held.content ?? '{}') as { device?: string }).device === device
  }
}

export function isAuthError(e: unknown): boolean {
  return e instanceof Anthropic.APIError && (e.status === 401 || e.status === 403)
}
