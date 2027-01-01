import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { earFiles } from '../electron/voice/catalog.ts'

const assets = join(import.meta.dirname, '../android/app/src/main/assets')
const right = (file, data) => createHash('sha256').update(data).digest('hex') === file.sha256

for (const file of earFiles('de')) {
  const path = join(assets, file.path)
  if (right(file, await readFile(path).catch(() => ''))) continue
  console.log(`fetching ${file.path}`)
  const res = await fetch(file.url)
  const data = Buffer.from(await res.arrayBuffer())
  if (!right(file, data)) throw new Error(`${file.url} is not the expected file (HTTP ${res.status})`)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}
