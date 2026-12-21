import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CODEX_VERSION, CodexPackage, codexTarget, integrityHex } from './package'

let dir = ''
let tgz: Buffer

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ensemble-codex-'))
  const src = join(dir, 'src')
  const bin = join(src, 'package', 'vendor', 'x86_64-unknown-linux-musl', 'bin')
  await mkdir(bin, { recursive: true })
  await mkdir(join(src, 'package', 'vendor', 'x86_64-unknown-linux-musl', 'codex-path'))
  await writeFile(join(bin, 'codex'), '#!/bin/sh\necho codex\n')
  await chmod(join(bin, 'codex'), 0o755)
  execFileSync('tar', ['-czf', join(dir, 'codex.tgz'), '-C', src, 'package'])
  tgz = await readFile(join(dir, 'codex.tgz'))
  await rm(src, { recursive: true })
  await rm(join(dir, 'codex.tgz'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const target = codexTarget('linux', 'x64')!
const meta = (body: Buffer, tarball = `https://registry.npmjs.org/@openai/codex/-/codex-${target.tag}.tgz`) => ({
  dist: { tarball, integrity: `sha512-${createHash('sha512').update(body).digest('base64')}` },
})

function registry(body: Buffer, info: unknown = meta(body)) {
  const urls: string[] = []
  const fetcher = async (url: string) => {
    urls.push(url)
    return url.endsWith('.tgz') ? new Response(new Uint8Array(body), { headers: { 'content-length': String(body.length) } }) : Response.json(info)
  }
  return { urls, fetcher }
}

describe('codexTarget', () => {
  it('names the npm build and the binary per platform', () => {
    expect(codexTarget('linux', 'x64')).toEqual({ tag: `${CODEX_VERSION}-linux-x64`, triple: 'x86_64-unknown-linux-musl', exe: 'codex' })
    expect(codexTarget('win32', 'x64')).toEqual({ tag: `${CODEX_VERSION}-win32-x64`, triple: 'x86_64-pc-windows-msvc', exe: 'codex.exe' })
    expect(codexTarget('linux', 'ia32')).toBeNull()
  })
})

describe('integrityHex', () => {
  it('reads the sha512 out of an npm integrity string', () => {
    const digest = createHash('sha512').update('x').digest()
    expect(integrityHex(`sha1-abc sha512-${digest.toString('base64')}`)).toBe(digest.toString('hex'))
    expect(integrityHex('sha1-abc')).toBeNull()
  })
})

describe('CodexPackage', () => {
  it('downloads the build named by npm, checks it and unpacks it', async () => {
    const { urls, fetcher } = registry(tgz)
    const seen: string[] = []
    const pkg = new CodexPackage(dir, target, fetcher, (s) => seen.push(s.state))
    expect(pkg.status().state).toBe('missing')
    expect(pkg.binary()).toBeNull()
    const done = await pkg.install()
    expect(done.state).toBe('ready')
    expect(urls).toEqual([`https://registry.npmjs.org/@openai/codex/${target.tag}`, `https://registry.npmjs.org/@openai/codex/-/codex-${target.tag}.tgz`])
    const bin = pkg.binary()!
    expect(execFileSync(bin.exe).toString()).toBe('codex\n')
    expect(bin.pathDir).toBe(join(dir, CODEX_VERSION, 'package', 'vendor', 'x86_64-unknown-linux-musl', 'codex-path'))
    expect(seen).toContain('downloading')
    expect((await readdir(dir)).sort()).toEqual([CODEX_VERSION, 'downloads'])
    expect(await readdir(join(dir, 'downloads'))).toEqual([])
  })

  it('keeps nothing when the checksum does not match', async () => {
    const bad = Buffer.from(tgz)
    bad[bad.length - 1] ^= 1
    const { fetcher } = registry(bad, meta(tgz))
    const pkg = new CodexPackage(dir, target, fetcher, () => undefined)
    const s = await pkg.install()
    expect(s.state).toBe('error')
    expect(s.error).toContain('Prüfsumme falsch')
    expect(pkg.binary()).toBeNull()
    expect(existsSync(join(dir, CODEX_VERSION))).toBe(false)
  })

  it('refuses a download from anywhere but the registry', async () => {
    const { urls, fetcher } = registry(tgz, meta(tgz, 'https://example.test/codex.tgz'))
    const s = await new CodexPackage(dir, target, fetcher, () => undefined).install()
    expect(s.state).toBe('error')
    expect(urls).toHaveLength(1)
  })

  it('removes an older version once the new one is in place', async () => {
    await mkdir(join(dir, '0.1.0', 'package'), { recursive: true })
    await new CodexPackage(dir, target, registry(tgz).fetcher, () => undefined).install()
    expect(existsSync(join(dir, '0.1.0'))).toBe(false)
  })

  it('says when there is no build for this PC', async () => {
    const pkg = new CodexPackage(dir, null, registry(tgz).fetcher, () => undefined)
    expect(pkg.status().state).toBe('unsupported')
    expect((await pkg.install()).state).toBe('unsupported')
  })
})
