import { app, shell } from 'electron'
import { access, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import type { Connector } from '../src/core/types'
import type { OwnPlugin } from '../src/platform/types'
import { readJson } from './json'
import { skillsOnly } from './ownPlugin'

type Servers = Record<string, McpServerConfig & { url?: string; command?: string; args?: string[] }>
type ConfigFile = { mcpServers?: Servers } | null

const OPENABLE = new Set([
  'pdf', 'md', 'txt', 'csv', 'tsv', 'json', 'log', 'html', 'htm', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif',
  'mp3', 'wav', 'ogg', 'm4a', 'mp4', 'webm', 'mov', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub',
])

const desktopConfig = () =>
  process.platform === 'darwin'
    ? join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
    : join(app.getPath('appData'), 'Claude', 'claude_desktop_config.json')

export async function outputDir() {
  const dir = join(app.getPath('documents'), 'Ensemble')
  await mkdir(dir, { recursive: true })
  return dir
}

export async function pluginsDir() {
  const dir = join(app.getPath('userData'), 'plugins')
  await mkdir(dir, { recursive: true })
  return dir
}

export async function ownPlugins(): Promise<OwnPlugin[]> {
  const dir = await pluginsDir()
  const found: OwnPlugin[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const path = join(dir, entry.name)
    const manifest = await readJson<{ name?: unknown }>(join(path, '.claude-plugin', 'plugin.json'))
    if (!manifest) continue
    const skills = await readdir(join(path, 'skills')).catch(() => [])
    const texts = await Promise.all(skills.map((skill) => readFile(join(path, 'skills', skill, 'SKILL.md'), 'utf8').catch(() => '')))
    found.push({ name: typeof manifest.name === 'string' && manifest.name ? manifest.name : entry.name, path, skillsOnly: skillsOnly(await readdir(path), manifest, texts) })
  }
  return found
}

export async function trashPlugin(path: string) {
  const target = resolve(path)
  if (dirname(target) !== (await pluginsDir())) throw new Error('Hier lassen sich nur Plugins löschen, die Claude für Ensemble gebaut hat.')
  await shell.trashItem(target)
}

const exists = (path: string) => access(path).then(() => true, () => false)

export async function openSafely(path: string) {
  const info = await stat(path).catch(() => null)
  if (info?.isDirectory() || (info?.isFile() && OPENABLE.has(extname(path).slice(1).toLowerCase()))) await shell.openPath(path)
  else shell.showItemInFolder(path)
}

export async function saveFile(name: string, data: Uint8Array) {
  const dir = join(await outputDir(), 'Cloud')
  await mkdir(dir, { recursive: true })
  const safe = basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_') || 'datei'
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  let path = join(dir, safe)
  for (let i = 2; await exists(path); i++) path = join(dir, `${stem} (${i})${ext}`)
  await writeFile(path, data)
  return path
}

export async function claudeMemory() {
  try {
    return await readFile(join(homedir(), '.claude', 'CLAUDE.md'), 'utf8')
  } catch {
    return ''
  }
}

export async function desktopServers(): Promise<Servers> {
  return (await readJson<ConfigFile>(desktopConfig()))?.mcpServers ?? {}
}

function toConnectors(servers: Servers, source: Connector['source']): Connector[] {
  return Object.entries(servers).map(([name, s]) => ({
    id: `${source}:${name}`,
    name,
    enabled: true,
    transport: s.type === 'http' || s.type === 'sse' ? s.type : 'stdio',
    url: s.url,
    command: s.command,
    args: s.args,
    source,
  }))
}

export async function claudeConnectors(): Promise<Connector[]> {
  const code = (await readJson<ConfigFile>(join(homedir(), '.claude.json')))?.mcpServers ?? {}
  return [...toConnectors(code, 'claude-code'), ...toConnectors(await desktopServers(), 'claude-desktop')]
}

export async function setAutostart(on: boolean) {
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] })
    return
  }
  const file = join(homedir(), '.config', 'autostart', 'ensemble.desktop')
  if (!on) return rm(file, { force: true })
  const exec = process.env.APPIMAGE ?? process.execPath
  await mkdir(join(homedir(), '.config', 'autostart'), { recursive: true })
  await writeFile(file, `[Desktop Entry]\nType=Application\nName=Ensemble\nExec="${exec}" --hidden\nX-GNOME-Autostart-enabled=true\n`)
}
