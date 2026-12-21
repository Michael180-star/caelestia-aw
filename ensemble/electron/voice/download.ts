import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { download, untar, type Fetcher } from '../download'
import type { PiperArchive, VoiceFile } from './catalog'

export type { Fetcher }

export const local = (dir: string, path: string) => join(dir, ...path.split('/'))

export function fetchFile(fetcher: Fetcher, file: VoiceFile, dir: string, onBytes: (n: number) => void): Promise<void> {
  return download(fetcher, file.url, local(dir, file.path), { algorithm: 'sha256', hex: file.sha256, size: file.size }, onBytes, file.path)
}

export async function unpack(archive: PiperArchive, dir: string): Promise<void> {
  const temp = join(dir, 'piper.new')
  await rm(temp, { recursive: true, force: true })
  await mkdir(temp, { recursive: true })
  await untar(local(dir, archive.path), temp)
  await writeFile(join(temp, 'piper', '.ok'), archive.sha256)
  await rm(join(dir, 'piper'), { recursive: true, force: true })
  await rename(join(temp, 'piper'), join(dir, 'piper'))
  await rm(temp, { recursive: true, force: true })
  await rm(local(dir, archive.path), { force: true })
}
