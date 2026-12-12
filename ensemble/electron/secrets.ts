import { app, safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const file = () => join(app.getPath('userData'), 'secrets.json')

async function load(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readFile(file(), 'utf8'))
  } catch {
    return {}
  }
}

let queue = Promise.resolve()

function update(change: (all: Record<string, string>) => void) {
  const next = queue.then(async () => {
    const all = await load()
    change(all)
    await writeFile(file(), JSON.stringify(all), { mode: 0o600 })
  })
  queue = next.catch(() => {})
  return next
}

export const secrets = {
  async get(key: string) {
    const value = (await load())[key]
    return value ? safeStorage.decryptString(Buffer.from(value, 'base64')) : null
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
