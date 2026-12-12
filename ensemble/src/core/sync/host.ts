import { store, type State } from '../store'
import { applyDoc, buildDoc, isMemoryPath, MEMORY_PREFIX } from './docs'
import type { StoreBinding, SyncHost } from './engine'

export function storeHost(): SyncHost {
  return {
    synced: () => store.get().synced,
    dirty: () => store.get().dirty,
    build: (key) => buildDoc(key, store.get()),
    apply: (key, content) => store.set((s) => applyDoc(key, content, s)),
    removed: (key) => {
      if (!key.startsWith('/relay/')) return
      const id = key.slice('/relay/'.length).replace('.json', '')
      store.set((s) => {
        const jobs = { ...s.jobs }
        if (jobs[id]?.origin === s.deviceId) delete jobs[id]
        return { jobs }
      })
    },
    markSynced: (key, ref, pushed) =>
      store.set((s: State) => {
        const synced = { ...s.synced }
        if (ref) synced[key] = ref
        else delete synced[key]
        const clean = pushed === null || (pushed !== undefined && buildDoc(key, s) === pushed)
        return { synced, dirty: clean ? s.dirty.filter((k) => k !== key) : s.dirty }
      }),
  }
}

export const syncBinding = (storeId: string): StoreBinding => ({
  storeId,
  key: (path) => path,
  path: (key) => (isMemoryPath(key) ? null : key),
})

export const memoryBinding = (storeId: string): StoreBinding => ({
  storeId,
  key: (path) => MEMORY_PREFIX + path,
  path: (key) => (isMemoryPath(key) ? key.slice(MEMORY_PREFIX.length) : null),
})
