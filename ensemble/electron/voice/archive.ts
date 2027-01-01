import { open, type FileHandle } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'

const END = 0x06054b50
const TAIL = 65_557

interface Entry {
  at: number
  size: number
  packed: boolean
}

async function piece(file: FileHandle, at: number, size: number): Promise<Buffer> {
  const out = Buffer.alloc(size)
  await file.read(out, 0, size, at)
  return out
}

async function directory(file: FileHandle): Promise<Map<string, Entry>> {
  const { size } = await file.stat()
  const tail = await piece(file, Math.max(0, size - TAIL), Math.min(size, TAIL))
  let end = tail.length - 22
  while (end >= 0 && tail.readUInt32LE(end) !== END) end--
  const entries = new Map<string, Entry>()
  if (end < 0) return entries
  const list = await piece(file, tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12))
  for (let at = 0; at + 46 <= list.length; ) {
    const name = list.readUInt16LE(at + 28)
    entries.set(list.toString('utf8', at + 46, at + 46 + name), { at: list.readUInt32LE(at + 42), size: list.readUInt32LE(at + 20), packed: list.readUInt16LE(at + 10) !== 0 })
    at += 46 + name + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32)
  }
  return entries
}

async function inside<T>(path: string, work: (file: FileHandle) => Promise<T>): Promise<T> {
  const file = await open(path)
  try {
    return await work(file)
  } finally {
    await file.close()
  }
}

export const listEntries = (path: string): Promise<Set<string>> =>
  inside(path, directory).then(
    (entries) => new Set(entries.keys()),
    () => new Set(),
  )

export const readEntry = (path: string, name: string): Promise<Buffer> =>
  inside(path, async (file) => {
    const entry = (await directory(file)).get(name)
    if (!entry) throw new Error(`${name} fehlt in ${path}`)
    const head = await piece(file, entry.at, 30)
    const data = await piece(file, entry.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), entry.size)
    return entry.packed ? inflateRawSync(data) : data
  })
