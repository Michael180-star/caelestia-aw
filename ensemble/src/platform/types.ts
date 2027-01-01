import type { Gear } from '../core/cloud/protocol'
import type { Listing, Place, TeamsProblem } from '../core/learn/teams'
import type { ReminderText } from '../core/plan/remind'
import type { Builtin, Connector, Device, PermissionLevel, RunEvent, ToolCall, ToolSpec, UsageSnapshot } from '../core/types'

export interface LocalRunRequest {
  runId: string
  kind: 'subscription' | 'api'
  secret: string | null
  login: LoginRef | null
  prompt: string
  resume?: string
  budgetUsd: number | null
  model: string
  effort: string
  permission: PermissionLevel
  gear: Gear
  system: string
  folders: string[]
  plugins: string[]
  terminal: boolean
  screen: boolean
  browser: { visible: boolean } | null
  connectors: Connector[]
  tools: ToolSpec[]
  executor: { account: string; reservePct: number; web: boolean } | null
}

export interface LoginRef {
  email: string
  org: string | null
}

export interface ClaudeLogin extends LoginRef {
  orgName: string | null
  plan: string | null
  expiresAt: number | null
  ended: boolean
  source: 'ensemble' | 'pc'
}

export interface LoginProgress {
  url: string
  wrongCode: boolean
}

export interface LocalStatus {
  binary: string | null
  version: string | null
  state: 'ready' | 'missing' | 'downloading' | 'error'
  progress: number
  error: string | null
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
  probe(kind: 'subscription' | 'api', secret: string | null, login: LoginRef | null): Promise<UsageSnapshot | null>
  logins(check: boolean): Promise<ClaudeLogin[]>
  login(email: string | null): Promise<ClaudeLogin>
  loginCode(code: string): void
  cancelLogin(): void
  logout(login: LoginRef): Promise<void>
  onLoginProgress(cb: (p: LoginProgress) => void): () => void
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
  pathFor(file: File): string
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

export interface RawRequest {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

export interface RawResponse {
  status: number
  cookies: string[]
  text: string
}

export interface PhoneLink {
  url: string
  until: number
}

export type PhoneProblem = 'missing' | 'token' | 'link' | 'offline'

export interface PhoneBridge {
  app(): Promise<{ version: string; size: number } | null>
  link(repo: string, token: string): Promise<PhoneLink | { problem: PhoneProblem }>
  onProgress(cb: (share: number) => void): () => void
  saveApp(): Promise<string>
}

export interface TeamsBar {
  title: string
  back: string
  signIn: string
  find: string
  open: string
  folder: string
  take: string
  checking: string
  retry: string
  problems: Record<TeamsProblem, string>
  dark: boolean
  accent: string
}

export interface TeamsPick {
  place: Place
  listing: Listing
}

export interface TeamsBridge {
  pick(from: Place | null, bar: TeamsBar): Promise<TeamsPick | null>
  list(place: Place): Promise<Listing>
  load(place: Place, path: string): Promise<Uint8Array>
  signOut(): Promise<void>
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
  chatgpt?: string
  prompts: Record<Builtin, string>
  texts: { taskDone: string; needsYou: string; needs: string; reply: string; plan: ReminderText }
  seen: string[]
}

export interface BackgroundReport {
  starts: { account: string; at: number }[]
}

export interface CodexInstall {
  state: 'missing' | 'downloading' | 'ready' | 'error' | 'unsupported'
  progress: number
  error: string | null
  size: number
}

export interface ChatgptLogin {
  email: string | null
  plan: string
}

export interface CodexBridge {
  status(): Promise<CodexInstall>
  install(): Promise<CodexInstall>
  login(account: string): Promise<ChatgptLogin>
  cancelLogin(account: string): void
  logout(account: string): Promise<void>
  account(account: string): Promise<ChatgptLogin | null>
  limits(account: string): Promise<UsageSnapshot | null>
  forget(account: string): Promise<void>
  signedIn(): Promise<string[]>
  onStatus(cb: (s: CodexInstall) => void): () => void
}

export interface VoiceInfo {
  id: string
  name: string
  lang: string
}

export interface VoiceDownload {
  state: 'missing' | 'downloading' | 'ready' | 'error'
  progress: number
  error: string | null
  size: number
}

export interface VoiceStatus {
  listen: boolean
  speak: boolean
  voices: VoiceInfo[]
  system?: boolean
  download?: VoiceDownload
}

export interface VoiceWant {
  language: string
  voice: string
}

export interface ListenOptions {
  language: string
  system?: boolean
  continuous?: boolean
  onPartial(text: string): void
  onPhase?(mic: boolean, writing: boolean): void
}

export interface SpeakOptions {
  language: string
  rate: number
  voice: string
}

export interface VoiceBridge {
  status(want: VoiceWant): Promise<VoiceStatus>
  prepare(want: VoiceWant): Promise<VoiceStatus>
  listen(opts: ListenOptions): Promise<string>
  stopListening(): void
  speak(text: string, opts: SpeakOptions): Promise<void>
  stopSpeaking(): void
  onStatus?(cb: (s: VoiceStatus) => void): () => void
}

export interface FileStore {
  put(id: string, name: string, data: Uint8Array): Promise<void>
  get(id: string, name: string): Promise<Uint8Array | null>
  ids(): Promise<string[]>
  remove(ids: string[]): Promise<void>
  path?(id: string, name: string): Promise<string | null>
}

export interface Platform {
  kind: Device['kind']
  name: string
  fetch: typeof fetch
  files: FileStore
  secrets: {
    get(key: string): Promise<string | null>
    set(key: string, value: string): Promise<void>
    remove(key: string): Promise<void>
  }
  notify(n: { title: string; body: string; tag?: string }): Promise<void>
  openExternal(url: string): Promise<void>
  untis?(req: RawRequest): Promise<RawResponse>
  calendar?(url: string): Promise<RawResponse>
  saveFile(name: string, data: Uint8Array): Promise<string | null>
  onResume(cb: () => void): () => void
  onBack?(back: () => boolean): () => void
  onNote?(open: (tag: string) => void): () => void
  phone?: PhoneBridge
  teams?: TeamsBridge
  pinHome?(): Promise<boolean>
  paint?(dark: boolean): Promise<void>
  onQuit?(cb: () => Promise<void>): void
  background?(config: BackgroundConfig | null): Promise<BackgroundReport | null>
  scan?(instructions: string): Promise<string | null>
  local?: LocalBridge
  pc?: PcBridge
  voice?: VoiceBridge
  codex?: CodexBridge
}
