import type { Connector, Device, PermissionLevel, RunEvent, ToolCall, ToolSpec, UsageSnapshot } from '../core/types'

export interface LocalRunRequest {
  runId: string
  kind: 'subscription' | 'api'
  secret: string | null
  prompt: string
  resume?: string
  budgetUsd: number | null
  model: string
  effort: string
  permission: PermissionLevel
  system: string
  folders: string[]
  plugins: string[]
  terminal: boolean
  screen: boolean
  browser: { visible: boolean } | null
  connectors: Connector[]
  tools: ToolSpec[]
}

export interface LocalStatus {
  binary: string | null
  version: string | null
  state: 'ready' | 'missing' | 'downloading' | 'error'
  progress: number
  error: string | null
  loggedIn: boolean
}

export interface BrowserStatus {
  kind: 'chrome' | 'edge' | 'system' | 'bundled'
  name: string
  path: string | null
  ready: boolean
}

export interface OwnPlugin {
  name: string
  path: string
  skillsOnly: boolean
}

export interface LocalBridge {
  status(): Promise<LocalStatus>
  install(): Promise<LocalStatus>
  start(req: LocalRunRequest): Promise<'started' | 'gone'>
  steer(runId: string, text: string): void
  stop(runId: string): void
  approve(runId: string, approvalId: string, allow: boolean): void
  probe(kind: 'subscription' | 'api', secret: string | null): Promise<UsageSnapshot | null>
  onEvent(cb: (runId: string, e: RunEvent) => void): () => void
  onToolCall(cb: (runId: string, call: Omit<ToolCall, 'threadId'>) => Promise<string>): () => void
  onStatus(cb: (s: LocalStatus) => void): () => void
}

interface PcBridge {
  outputDir(): Promise<string>
  pluginsDir(): Promise<string>
  ownPlugins(): Promise<OwnPlugin[]>
  trashPlugin(path: string): Promise<void>
  browser(): Promise<BrowserStatus>
  installBrowser(): Promise<BrowserStatus>
  pickFolder(): Promise<string | null>
  openPath(path: string): Promise<void>
  claudeMemory(): Promise<string>
  claudeConnectors(): Promise<Connector[]>
  setAutostart(on: boolean): Promise<void>
  setTray(on: boolean, labels: { open: string; quit: string }): Promise<void>
  setChrome(color: string, symbol: string): Promise<void>
  takeSetup(): Promise<SetupRequest | null>
  setupDone(path: string, ok: boolean): Promise<void>
  onSetup(cb: () => void): () => void
}

export interface SetupRequest {
  path: string
  text: string | null
}

export interface BackgroundConfig {
  repo: string
  branch: string
  github: string
  device: string
  routines: Record<string, string>
  system: string
  prompts: { brief: string; checkin: string }
  texts: { taskDone: string; needsYou: string; reply: string }
  seen: string[]
}

export interface BackgroundReport {
  starts: { account: string; at: number }[]
}

export interface Platform {
  kind: Device['kind']
  name: string
  fetch: typeof fetch
  secrets: {
    get(key: string): Promise<string | null>
    set(key: string, value: string): Promise<void>
    remove(key: string): Promise<void>
  }
  notify(n: { title: string; body: string; tag?: string }): Promise<void>
  openExternal(url: string): Promise<void>
  saveFile(name: string, data: Uint8Array): Promise<string | null>
  onResume(cb: () => void): () => void
  onQuit?(cb: () => Promise<void>): void
  background?(config: BackgroundConfig | null): Promise<BackgroundReport | null>
  scan?(instructions: string): Promise<string | null>
  local?: LocalBridge
  pc?: PcBridge
}
