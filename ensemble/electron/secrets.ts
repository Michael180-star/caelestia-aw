import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson } from './json'

const file = () => join(app.getPath('userData'), 'secrets.json')
const load = async () => (await readJson<Record<string, string>>(file())) ?? {}

let queue = Promise.resolve()

function update(change: (all: Record<string, string>) => void) {
  const next = queue.then(async () => {
    const all = await load()
    change(all)
    await writeJson(file(), all)
  })
  queue = next.catch(() => {})
  return next
}

export const secrets = {
  async get(key: string) {
    const value = (await load())[key]
    if (!value) return null
    try {
      return safeStorage.decryptString(Buffer.from(value, 'base64'))
    } catch {
      return null
    }
  },
  set: (key: string, value: string) =>
    update((all) => {
      all[key] = safeStorage.encryptString(value).toString('base64')
    }),
  remove: (key: string) =>
    update((all) => {
      delete all[key]
    }),
}
