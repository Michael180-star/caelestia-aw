import { access, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileStore } from '../src/platform/types'

const goodId = (id: string) => /^[\w-]+$/.test(id)
const goodName = (name: string) => !!name && !/^\.{1,2}$|[/\\\0]/.test(name)

export function diskFiles(dir: string): Required<FileStore> & { folder(): Promise<string> } {
  const at = (id: string, name: string) => (goodId(id) && goodName(name) ? join(dir, id, name) : null)
  return {
    async folder() {
      await mkdir(dir, { recursive: true })
      return dir
    },
    async put(id, name, data) {
      const path = at(id, name)
      if (!path) throw new Error('Dieser Dateiname geht hier nicht.')
      await mkdir(join(dir, id), { recursive: true })
      await writeFile(`${path}.part`, data)
      await rename(`${path}.part`, path)
    },
    async get(id, name) {
      const path = at(id, name)
      return path ? readFile(path).catch(() => null) : null
    },
    async path(id, name) {
      const path = at(id, name)
      return path ? access(path).then(() => path, () => null) : null
    },
    ids: () => readdir(dir).catch(() => []),
    async remove(ids) {
      for (const id of ids.filter(goodId)) await rm(join(dir, id), { recursive: true, force: true })
    },
  }
}
