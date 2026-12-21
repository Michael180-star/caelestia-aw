import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

export type Fetcher = (url: string) => Promise<Response>

export interface Checksum {
  algorithm: 'sha256' | 'sha512'
  hex: string
  size?: number
}

export async function download(fetcher: Fetcher, url: string, dest: string, check: Checksum, onBytes: (n: number, total: number) => void, name = basename(dest)): Promise<void> {
  const part = `${dest}.part`
  await mkdir(dirname(dest), { recursive: true })
  const res = await fetcher(url)
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || check.size || 0
  const hash = createHash(check.algorithm)
  let size = 0
  const count = new Transform({
    transform(chunk: Buffer, _, done) {
      hash.update(chunk)
      size += chunk.length
      onBytes(chunk.length, total)
      done(null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(res.body as never), count, createWriteStream(part))
    if ((check.size !== undefined && size !== check.size) || hash.digest('hex') !== check.hex) throw new Error(`Prüfsumme falsch: ${name}`)
    await rename(part, dest)
  } catch (e) {
    await rm(part, { force: true })
    throw e
  }
}

export async function untar(archive: string, into: string): Promise<void> {
  await promisify(execFile)('tar', ['-xf', archive, '-C', into])
}
