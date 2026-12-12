import type { Connector, Device, RunEvent, ToolCall, ToolSpec, UsageSnapshot } from '../core/types'

export interface LocalRunRequest {
  runId: string
  kind: 'subscription' | 'api'
  secret: string | null
  prompt: string
  resume?: string
  model: string
  effort: string
  permission: 'auto' | 'default' | 'bypassPermissions'
  system: string
  folders: string[]
  terminal: boolean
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

export interface LocalBridge {
  status(): Promise<LocalStatus>
  install(): Promise<LocalStatus>
  start(req: LocalRunRequest): Promise<void>
  steer(runId: string, text: string): void
  stop(runId: string): void
  approve(runId: string, approvalId: string, allow: boolean): void
  probe(kind: 'subscription' | 'api', secret: string | null): Promise<UsageSnapshot | null>
  onEvent(cb: (runId: string, e: RunEvent) => void): () => void
  onToolCall(cb: (runId: string, call: Omit<ToolCall, 'threadId'>) => Promise<string>): () => void
  onStatus(cb: (s: LocalStatus) => void): () => void
}

export interface PcBridge {
  outputDir(): Promise<string>
  pickFolder(): Promise<string | null>
  openPath(path: string): Promise<void>
  claudeMemory(): Promise<string>
  claudeConnectors(): Promise<Connector[]>
  setAutostart(on: boolean): Promise<void>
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
  onResume(cb: () => void): () => void
  local?: LocalBridge
  pc?: PcBridge
}
