import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CodexInstall } from '../../src/platform/types'
import { download, untar, type Fetcher } from '../download'

export const CODEX_VERSION = '0.179.0'
const REGISTRY = 'https://registry.npmjs.org/@openai/codex'
const TICK = 250

const TRIPLES: Record<string, string> = {
  'linux-x64': 'x86_64-unknown-linux-musl',
  'linux-arm64': 'aarch64-unknown-linux-musl',
  'win32-x64': 'x86_64-pc-windows-msvc',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin',
}

export interface CodexTarget {
  tag: string
  triple: string
  exe: string
}

export interface CodexBinary {
  exe: string
  pathDir: string
}

export function codexTarget(platform: string, arch: string): CodexTarget | null {
  const triple = TRIPLES[`${platform}-${arch}`]
  return triple ? { tag: `${CODEX_VERSION}-${platform}-${arch}`, triple, exe: platform === 'win32' ? 'codex.exe' : 'codex' } : null
}

export function integrityHex(integrity: string): string | null {
  const sha = integrity
    .split(/\s+/)
    .map((part) => /^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(part)?.[1])
    .find(Boolean)
  return sha ? Buffer.from(sha, 'base64').toString('hex') : null
}

export class CodexPackage {
  private job: Promise<void> | null = null
  private loaded = 0
  private total = 0
  private error: string | null = null
  private tick = 0

  constructor(
    private dir: string,
    private target: CodexTarget | null,
    private fetcher: Fetcher,
    private emit: (s: CodexInstall) => void,
  ) {}

  private root() {
    return join(this.dir, CODEX_VERSION)
  }

  binary(): CodexBinary | null {
    if (!this.target) return null
    const base = join(this.root(), 'package', 'vendor', this.target.triple)
    const exe = join(base, 'bin', this.target.exe)
    return existsSync(join(this.root(), '.ok')) && existsSync(exe) ? { exe, pathDir: join(base, 'codex-path') } : null
  }

  status(): CodexInstall {
    if (!this.target) return { state: 'unsupported', progress: 0, error: null, size: 0 }
    if (this.job) return { state: 'downloading', progress: this.total ? this.loaded / this.total : 0, error: null, size: this.total }
    if (this.binary()) return { state: 'ready', progress: 1, error: null, size: 0 }
    return { state: this.error ? 'error' : 'missing', progress: 0, error: this.error, size: 0 }
  }

  async install(): Promise<CodexInstall> {
    if (this.target && !this.binary()) {
      this.job ??= this.fetch(this.target)
        .then(
          () => void (this.error = null),
          (e: unknown) => void (this.error = e instanceof Error ? e.message : String(e)),
        )
        .finally(() => (this.job = null))
      this.emit(this.status())
      await this.job
    }
    const s = this.status()
    this.emit(s)
    return s
  }

  private async fetch(target: CodexTarget) {
    this.loaded = 0
    this.total = 0
    const res = await this.fetcher(`${REGISTRY}/${target.tag}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const { dist } = ((await res.json()) ?? {}) as { dist?: { tarball?: string; integrity?: string } }
    const hex = integrityHex(dist?.integrity ?? '')
    if (dist?.tarball !== `${REGISTRY}/-/codex-${target.tag}.tgz` || !hex) throw new Error('Die Angaben von npm passen nicht zu Codex.')
    const archive = join(this.dir, 'downloads', `codex-${target.tag}.tgz`)
    await download(this.fetcher, dist.tarball, archive, { algorithm: 'sha512', hex }, (n, total) => {
      this.loaded += n
      this.total = total
      const now = Date.now()
      if (now - this.tick < TICK) return
      this.tick = now
      if (this.job) this.emit(this.status())
    })
    const temp = join(this.dir, `${CODEX_VERSION}.new`)
    await rm(temp, { recursive: true, force: true })
    await mkdir(temp, { recursive: true })
    try {
      await untar(archive, temp)
      await writeFile(join(temp, '.ok'), hex)
      await rm(this.root(), { recursive: true, force: true })
      await rename(temp, this.root())
    } finally {
      await rm(temp, { recursive: true, force: true })
      await rm(archive, { force: true })
    }
    for (const name of await readdir(this.dir)) if (/^\d+\.\d+\.\d+$/.test(name) && name !== CODEX_VERSION) await rm(join(this.dir, name), { recursive: true, force: true })
  }
}
