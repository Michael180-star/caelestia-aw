import { createStore, get, set, type UseStore } from 'idb-keyval'
import { PERSISTED_KEYS, store, type PersistedState } from './store'

const KEY = 'state-v1'

export async function loadPersisted(db: UseStore = createStore('ensemble', 'kv')): Promise<void> {
  const saved = await get<Partial<PersistedState>>(KEY, db)
  if (saved) store.set((s) => ({ ...saved, settings: { ...s.settings, ...saved.settings } }))
}

export function persistChanges(db: UseStore = createStore('ensemble', 'kv'), delay = 400): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let last: Partial<PersistedState> = {}
  const flush = () => {
    timer = null
    const s = store.get()
    const snapshot = Object.fromEntries(PERSISTED_KEYS.map((k) => [k, s[k]])) as Partial<PersistedState>
    if (PERSISTED_KEYS.every((k) => snapshot[k] === last[k])) return
    last = snapshot
    void set(KEY, snapshot, db)
  }
  const unsubscribe = store.subscribe(() => {
    if (!timer) timer = setTimeout(flush, delay)
  })
  return () => {
    unsubscribe()
    if (timer) {
      clearTimeout(timer)
      flush()
    }
  }
}
