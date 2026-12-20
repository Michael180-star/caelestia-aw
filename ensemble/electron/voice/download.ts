import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { PiperArchive, VoiceFile } from './catalog'

export type Fetcher = (url: string) => Promise<Response>

export const local = (dir: string, path: string) => join(dir, ...path.split('/'))

export async function fetchFile(fetcher: Fetcher, file: VoiceFile, dir: string, onBytes: (n: number) => void): Promise<void> {
  const dest = local(dir, file.path)
  const part = `${dest}.part`
  await mkdir(dirname(dest), { recursive: true })
  const res = await fetcher(file.url)
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
  const hash = createHash('sha256')
  let size = 0
  const count = new Transform({
    transform(chunk: Buffer, _, done) {
      hash.update(chunk)
      size += chunk.length
      onBytes(chunk.length)
      done(null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(res.body as never), count, createWriteStream(part))
    if (size !== file.size || hash.digest('hex') !== file.sha256) throw new Error(`Prüfsumme falsch: ${file.path}`)
    await rename(part, dest)
  } catch (e) {
    await rm(part, { force: true })
    throw e
  }
}

export async function unpack(archive: PiperArchive, dir: string): Promise<void> {
  const temp = join(dir, 'piper.new')
  await rm(temp, { recursive: true, force: true })
  await mkdir(temp, { recursive: true })
  await promisify(execFile)('tar', ['-xf', local(dir, archive.path), '-C', temp])
  await writeFile(join(temp, 'piper', '.ok'), archive.sha256)
  await rm(join(dir, 'piper'), { recursive: true, force: true })
  await rename(join(temp, 'piper'), join(dir, 'piper'))
  await rm(temp, { recursive: true, force: true })
  await rm(local(dir, archive.path), { force: true })
}
