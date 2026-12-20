import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetchFile, unpack } from './download'

const body = Buffer.from('Stimme '.repeat(5000))
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const file = { url: 'https://example.test/v.onnx', path: 'voices/v.onnx', size: body.length, sha256: sha(body) }
let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ensemble-voice-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('fetchFile', () => {
  it('stores the file once size and checksum match and counts the bytes', async () => {
    const urls: string[] = []
    let bytes = 0
    await fetchFile(async (url) => (urls.push(url), new Response(body)), file, dir, (n) => (bytes += n))
    expect(urls).toEqual([file.url])
    expect(bytes).toBe(body.length)
    expect(await readFile(join(dir, 'voices', 'v.onnx'))).toEqual(body)
    expect(await readdir(join(dir, 'voices'))).toEqual(['v.onnx'])
  })

  it('throws away a file whose checksum is wrong', async () => {
    const bad = Buffer.from(body)
    bad[10] = 0
    await expect(fetchFile(async () => new Response(bad), file, dir, () => undefined)).rejects.toThrow('Prüfsumme falsch: voices/v.onnx')
    expect(await readdir(join(dir, 'voices'))).toEqual([])
  })

  it('reports a failed request', async () => {
    await expect(fetchFile(async () => new Response('weg', { status: 404 }), file, dir, () => undefined)).rejects.toThrow('HTTP 404')
  })
})

describe('unpack', () => {
  it('replaces the Piper folder and marks the build it came from', async () => {
    const src = join(dir, 'src')
    await mkdir(join(src, 'piper'), { recursive: true })
    await writeFile(join(src, 'piper', 'piper'), 'neu')
    await mkdir(join(dir, 'downloads'))
    const archive = { url: '', path: 'downloads/piper.tar.gz', size: 0, sha256: 'abc', bin: 'piper/piper' }
    execFileSync('tar', ['-czf', join(dir, 'downloads', 'piper.tar.gz'), '-C', src, 'piper'])
    await mkdir(join(dir, 'piper'))
    await writeFile(join(dir, 'piper', 'alt'), 'alt')
    await unpack(archive, dir)
    expect(await readFile(join(dir, 'piper', 'piper'), 'utf8')).toBe('neu')
    expect(await readFile(join(dir, 'piper', '.ok'), 'utf8')).toBe('abc')
    expect(existsSync(join(dir, 'piper', 'alt'))).toBe(false)
    expect(existsSync(join(dir, 'downloads', 'piper.tar.gz'))).toBe(false)
    expect(existsSync(join(dir, 'piper.new'))).toBe(false)
  })
})
