import { clear, createStore, get, set, type UseStore } from 'idb-keyval'
import { PERSISTED_KEYS, store, type PersistedState } from './store'

const KEY = 'state-v1'

let shared: UseStore | null = null
const appDb = () => (shared ??= createStore('ensemble', 'kv'))

export async function loadPersisted(db: UseStore = appDb()): Promise<void> {
  const saved = await get<Partial<PersistedState>>(KEY, db)
  if (!saved) return
  store.set((s) => ({ ...saved, settings: { ...s.settings, ...saved.settings, notify: { ...s.settings.notify, ...saved.settings?.notify } } }))
}

export function snapshot(): Partial<PersistedState> {
  const s = store.get()
  return Object.fromEntries(PERSISTED_KEYS.map((k) => [k, s[k]])) as Partial<PersistedState>
}

export function clearPersisted(db: UseStore = appDb()): Promise<void> {
  return clear(db)
}

export function persistChanges(db: UseStore = appDb(), delay = 400): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let last: Partial<PersistedState> = {}
  const flush = () => {
    timer = null
    const next = snapshot()
    if (PERSISTED_KEYS.every((k) => next[k] === last[k])) return
    last = next
    void set(KEY, next, db)
  }
  const unsubscribe = store.subscribe(() => {
    if (!timer) timer = setTimeout(flush, delay)
  })
  const now = () => {
    if (timer) clearTimeout(timer)
    flush()
  }
  const hidden = () => {
    if (document.visibilityState === 'hidden') now()
  }
  const page = typeof document !== 'undefined'
  if (page) {
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', now)
  }
  return () => {
    unsubscribe()
    if (page) {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', now)
    }
    if (timer) now()
  }
}
