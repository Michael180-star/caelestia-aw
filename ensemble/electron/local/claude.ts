import { app, net } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import manifest from '../../node_modules/@anthropic-ai/claude-agent-sdk/manifest.json'
import sdk from '../../node_modules/@anthropic-ai/claude-agent-sdk/package.json'
import type { LocalStatus } from '../../src/platform/types'

interface Target {
  binary: string
  checksum: string
  size: number
}

const glibc = () => Boolean((process.report?.getReport() as { header?: { glibcVersionRuntime?: string } }).header?.glibcVersionRuntime)
const key = `${process.platform}-${process.arch}${process.platform === 'linux' && !glibc() ? '-musl' : ''}`
const target = (manifest.platforms as Record<string, Target | undefined>)[key]
const root = () => join(app.getPath('userData'), 'claude')
const installed = () => (target ? join(root(), manifest.version, target.binary) : null)

function bundled() {
  if (app.isPackaged || !target) return null
  const path = join(app.getAppPath(), 'node_modules', '@anthropic-ai', `claude-agent-sdk-${key}`, target.binary)
  return existsSync(path) ? path : null
}

export function binary(): string | null {
  const path = installed()
  return path && existsSync(path) ? path : bundled()
}

export function claudeHome() {
  const dir = process.env.CLAUDE_CONFIG_DIR
  return dir ? { dir, config: join(dir, '.claude.json') } : { dir: join(homedir(), '.claude'), config: join(homedir(), '.claude.json') }
}

export function claudeEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `ensemble/${app.getVersion()}` }
  delete env.ANTHROPIC_API_KEY
  delete env.ANTHROPIC_AUTH_TOKEN
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  return env
}

let current: LocalStatus = { binary: null, version: manifest.version, state: 'missing', progress: 0, error: null }

export async function status(): Promise<LocalStatus> {
  const path = binary()
  if (current.state !== 'downloading') current = { ...current, binary: path, state: path ? 'ready' : current.error ? 'error' : 'missing' }
  return current
}

function sha256(path: string) {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')))
  })
}

function untar(archive: string, dir: string, entry: string) {
  return new Promise<void>((resolve, reject) => {
    const tar = spawn('tar', ['-xzf', archive, '-C', dir, entry], { stdio: 'ignore' })
    tar.on('error', reject)
    tar.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tar endete mit ${code}`))))
  })
}

async function download(report: (s: LocalStatus) => void) {
  if (!target) throw new Error(`Keine Claude-Code-Version für ${key}`)
  await mkdir(root(), { recursive: true })
  const work = await mkdtemp(join(root(), 'download-'))
  try {
    const res = await net.fetch(`https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-${key}/-/claude-agent-sdk-${key}-${sdk.version}.tgz`)
    if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status})`)
    const total = Number(res.headers.get('content-length')) || target.size
    const archive = join(work, 'claude.tgz')
    let received = 0
    let shown = 0
    await pipeline(
      Readable.fromWeb(res.body as NodeReadableStream<Uint8Array>),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          received += chunk.length
          const progress = Math.min(received / total, 1)
          if (progress - shown >= 0.01) report((current = { ...current, progress: (shown = progress) }))
          yield chunk
        }
      },
      createWriteStream(archive),
    )
    await untar(archive, work, `package/${target.binary}`)
    const file = join(work, 'package', target.binary)
    if ((await sha256(file)) !== target.checksum) throw new Error('Die Prüfsumme der heruntergeladenen Datei stimmt nicht.')
    await chmod(file, 0o755)
    await mkdir(join(root(), manifest.version), { recursive: true })
    await rename(file, installed()!)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
  for (const entry of await readdir(root())) if (entry !== manifest.version) await rm(join(root(), entry), { recursive: true, force: true })
}

export async function upgrade(report: (s: LocalStatus) => void): Promise<void> {
  if (binary()) return
  const entries = await readdir(root()).catch(() => [])
  if (entries.some((e) => e !== manifest.version && !e.startsWith('download-'))) await install(report)
}

let installing: Promise<LocalStatus> | null = null

export function install(report: (s: LocalStatus) => void): Promise<LocalStatus> {
  installing ??= (async () => {
    report((current = { ...current, state: 'downloading', progress: 0, error: null }))
    try {
      await download(report)
      current = { ...current, state: 'ready', progress: 1 }
    } catch (err) {
      current = { ...current, state: 'error', error: err instanceof Error ? err.message : String(err) }
    }
    const s = await status()
    report(s)
    return s
  })().finally(() => {
    installing = null
  })
  return installing
}
