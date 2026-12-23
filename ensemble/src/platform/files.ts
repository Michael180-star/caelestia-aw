import { createStore, delMany, get, keys, set, type UseStore } from 'idb-keyval'
import type { FileStore } from './types'

export function idbFiles(db: UseStore = createStore('ensemble-files', 'files')): FileStore {
  return {
    put: (id, _name, data) => set(id, data, db),
    get: async (id) => (await get<Uint8Array>(id, db)) ?? null,
    ids: () => keys<string>(db),
    remove: (ids) => delMany(ids, db),
  }
}
