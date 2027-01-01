import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readEntry, listEntries } from './archive'

let dir = ''
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'ensemble-zip-'))))
afterEach(() => rm(dir, { recursive: true, force: true }))

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 251)

async function pack(name = 'app.apk') {
  const path = join(dir, name)
  await writeFile(path, zipSync({ 'assets/ear/de/encoder.onnx': [bytes(200_000), { level: 0 }], 'assets/ear/de/tokens.txt': [bytes(5000), { level: 6 }], 'AndroidManifest.xml': bytes(10) }, { comment: 'x'.repeat(300) }))
  return path
}

describe('files inside the phone app', () => {
  it('are read without unpacking the rest, stored or packed', async () => {
    const path = await pack()
    expect([...(await listEntries(path))]).toEqual(['assets/ear/de/encoder.onnx', 'assets/ear/de/tokens.txt', 'AndroidManifest.xml'])
    expect(Buffer.compare(await readEntry(path, 'assets/ear/de/encoder.onnx'), bytes(200_000))).toBe(0)
    expect(Buffer.compare(await readEntry(path, 'assets/ear/de/tokens.txt'), bytes(5000))).toBe(0)
  })

  it('are simply not there when the app is missing, broken or older', async () => {
    const path = await pack()
    await expect(readEntry(path, 'assets/ear/en/encoder.onnx')).rejects.toThrow('assets/ear/en/encoder.onnx')
    expect((await listEntries(join(dir, 'none.apk'))).size).toBe(0)
    await writeFile(join(dir, 'broken.apk'), 'kein Archiv')
    expect((await listEntries(join(dir, 'broken.apk'))).size).toBe(0)
  })
})
