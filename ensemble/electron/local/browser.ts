import { app } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { access, constants, mkdir, mkdtemp, open, readFile, readlink, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { McpStdioServerConfig } from '@anthropic-ai/claude-agent-sdk'
import type { BrowserStatus } from '../../src/platform/types'
import { readJson } from '../json'
import { browserArgs, lockPid } from './browserArgs'

const modules = () => join(app.isPackaged ? join(process.resourcesPath, 'browser') : app.getAppPath(), 'node_modules')
const cli = () => join(modules(), '@playwright', 'mcp', 'cli.js')
const home = () => join(app.getPath('userData'), 'browser')
const profile = (slot: number) => join(home(), `profile-${slot}`)
const downloads = () => join(home(), 'downloads')

export const browserOutput = () => join(home(), 'output')

const SYSTEM_BROWSERS = [
  ['chromium', 'Chromium'],
  ['chromium-browser', 'Chromium'],
  ['google-chrome-stable', 'Google Chrome'],
  ['brave', 'Brave'],
  ['brave-browser', 'Brave'],
  ['microsoft-edge-stable', 'Microsoft Edge'],
  ['vivaldi-stable', 'Vivaldi'],
]

const runnable = (path: string) => access(path, constants.X_OK).then(() => stat(path)).then((info) => info.isFile(), () => false)
const succeeds = (file: string, args: string[]) => new Promise<boolean>((resolve) => execFile(file, args, { timeout: 20_000 }, (err) => resolve(!err)))

async function head(path: string) {
  const file = await open(path).catch(() => null)
  const read = await file?.read(Buffer.alloc(4096), 0, 4096, 0).catch(() => null)
  await file?.close()
  return read ? read.buffer.toString('latin1', 0, read.bytesRead) : ''
}

async function onPath(name: string) {
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const path = join(dir, name)
    if (!path.startsWith('/snap/') && (await runnable(path)) && !(await head(path)).includes('/snap/')) return path
  }
  return null
}

function chromePaths(): string[] {
  if (process.platform === 'linux') return ['/opt/google/chrome/chrome']
  if (process.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  if (process.platform !== 'win32') return []
  return [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']].filter((root): root is string => !!root).map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'))
}

async function bundledDir() {
  const list = await readJson<{ browsers: { name: string; revision: string }[] }>(join(modules(), 'playwright-core', 'browsers.json'))
  const revision = list?.browsers.find((b) => b.name === 'chromium')?.revision
  return revision ? join(downloads(), `chromium-${revision}`) : null
}

async function bundledReady() {
  const dir = await bundledDir()
  return !!dir && access(join(dir, 'INSTALLATION_COMPLETE')).then(() => true, () => false)
}

let sandbox: Promise<boolean> | null = null

function sandboxWorks() {
  sandbox ??= (async () => {
    const dir = await bundledDir()
    const scratch = await mkdtemp(join(tmpdir(), 'ensemble-'))
    try {
      return !!dir && (await succeeds(join(dir, 'chrome-linux64', 'chrome'), ['--headless', '--no-first-run', `--user-data-dir=${scratch}`, '--dump-dom', 'about:blank']))
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  })().catch(() => false)
  return sandbox
}

export async function findBrowser(): Promise<BrowserStatus> {
  for (const path of chromePaths()) if (await runnable(path)) return { kind: 'chrome', name: 'Google Chrome', path, ready: true }
  if (process.platform === 'win32') return { kind: 'edge', name: 'Microsoft Edge', path: null, ready: true }
  if (process.platform === 'linux') {
    for (const [command, name] of SYSTEM_BROWSERS) {
      const path = await onPath(command)
      if (path) return { kind: 'system', name, path, ready: true }
    }
  }
  return { kind: 'bundled', name: 'Chromium', path: null, ready: await bundledReady() }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function profileBusy(slot: number) {
  const pid = lockPid(await readlink(join(profile(slot), 'SingletonLock')).catch(() => null))
  if (!pid || !alive(pid)) return false
  if (process.platform !== 'linux') return true
  const args = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
  return args.split('\0').includes(`--user-data-dir=${profile(slot)}`)
}

export async function claimProfile(taken: Iterable<number>): Promise<number> {
  await mkdir(browserOutput(), { recursive: true })
  const used = new Set(taken)
  for (let slot = 1; ; slot++) if (!used.has(slot) && !(await profileBusy(slot))) return slot
}

function nodeEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  return { ...env, ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '', CLAUDE_CODE_OAUTH_TOKEN: '', ELECTRON_RUN_AS_NODE: '1', PLAYWRIGHT_BROWSERS_PATH: downloads() }
}

export async function browserServer(browser: BrowserStatus, slot: number, visible: boolean): Promise<McpStdioServerConfig> {
  const sandboxed = browser.kind === 'bundled' && process.platform === 'linux' && (await sandboxWorks())
  const env = { ...nodeEnv(), ...(sandboxed ? { PLAYWRIGHT_MCP_SANDBOX: 'true' } : {}) }
  return { type: 'stdio', command: process.execPath, args: browserArgs({ cli: cli(), headless: !visible, profile: profile(slot), output: browserOutput(), browser }), env }
}

let installing: Promise<BrowserStatus> | null = null

export function installBrowser(): Promise<BrowserStatus> {
  installing ??= new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [cli(), 'install-browser', '--no-shell', 'chromium'], { env: nodeEnv(), stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''
    child.stderr.on('data', (chunk: Buffer) => (errors = (errors + chunk.toString()).slice(-2000)))
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(errors.trim().split('\n').pop() || `Die Installation endete mit ${code}.`))))
  })
    .then(findBrowser)
    .finally(() => (installing = null))
  return installing
}
