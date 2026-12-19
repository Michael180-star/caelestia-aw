import { store, type State, type SyncedRef } from '../store'
import { applyDoc, buildDoc } from './docs'

export interface SyncHost {
  synced(): Record<string, SyncedRef>
  dirty(): string[]
  build(key: string): string | null
  apply(key: string, content: string): void
  removed(key: string): void
  markSynced(key: string, ref: SyncedRef | null, pushed?: string | null): void
}

export function storeHost(): SyncHost {
  return {
    synced: () => store.get().synced,
    dirty: () => store.get().dirty,
    build: (key) => buildDoc(key, store.get()),
    apply: (key, content) => store.set((s) => applyDoc(key, content, s)),
    removed: (key) => {
      const id = /^\/relay\/(.+)\.json$/.exec(key)?.[1]
      if (!id) return
      store.set((s) => {
        if (s.jobs[id]?.origin !== s.deviceId) return {}
        const jobs = { ...s.jobs }
        delete jobs[id]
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
