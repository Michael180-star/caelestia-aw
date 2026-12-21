import { mkdir, rm } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { approvalFor, describeTool } from '../../src/core/activity'
import type { Activity, Approval, PermissionLevel, UsageSnapshot } from '../../src/core/types'
import type { ChatgptLogin, CodexInstall } from '../../src/platform/types'
import { codexActivity, isLimitError, overLimit, sandboxFor, snapshotOf, type CodexItem, type CodexLimits, type CodexTurnError, type Sandbox } from './map'
import type { CodexBinary } from './package'
import { Rpc, type RpcProcess } from './rpc'

const IDLE = 10 * 60_000
const LOGIN_WAIT = 10 * 60_000

export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

export interface DynamicTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface StdioServer {
  command: string
  args: string[]
  env: Record<string, string>
}

export interface ExecuteRequest {
  account: string
  key: string
  task: string
  cwd: string
  roots: string[]
  permission: PermissionLevel
  reservePct: number
  web: boolean
  browser: StdioServer | null
  tools: DynamicTool[]
  instructions: string
}

export interface ExecuteHooks {
  signal: AbortSignal
  activity(a: Activity): void
  approve(a: Approval): Promise<boolean>
  tool(name: string, input: Record<string, unknown>): Promise<ToolContent[]>
  usage(s: UsageSnapshot): void
}

export interface CodexHostDeps {
  dir: string
  version: string
  pkg: { binary(): CodexBinary | null; install(): Promise<CodexInstall> }
  spawn(exe: string, args: string[], env: Record<string, string>): RpcProcess
  open(url: string): Promise<void>
}

export class CodexLogin extends Error {
  constructor() {
    super('ChatGPT ist nicht mehr angemeldet.')
  }
}

export class CodexLimit extends Error {
  constructor(readonly resetsAt: number | null) {
    super('ChatGPT ist am Limit.')
  }
}

interface Server {
  rpc: Rpc
  busy: number
  idle?: ReturnType<typeof setTimeout>
  loaded: Set<string>
  runs: Map<string, Execution>
  closed: Promise<never>
}

interface Execution {
  hooks: ExecuteHooks
  items: Map<string, CodexItem>
  limits: UsageSnapshot
  reservePct: number
  over: { resetsAt: number | null } | null
  interrupt(): void
}

interface Turn {
  id: string
  status: string
  error: CodexTurnError | null
}

const record = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

function sandboxPolicy(mode: Sandbox, roots: string[]) {
  if (mode.sandbox === 'danger-full-access') return { type: 'dangerFullAccess' }
  if (mode.sandbox === 'read-only') return { type: 'readOnly', networkAccess: mode.network }
  return { type: 'workspaceWrite', writableRoots: roots, networkAccess: mode.network, excludeTmpdirEnvVar: false, excludeSlashTmp: false }
}

function processEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  delete env.OPENAI_API_KEY
  delete env.CODEX_API_KEY
  return env
}

function summary(text: string, items: Iterable<CodexItem>): string {
  const files = new Set<string>()
  let failed = 0
  for (const item of items) {
    if (item.type === 'fileChange' && item.status === 'completed') for (const c of Array.isArray(item.changes) ? item.changes : []) files.add(String(record(c).path))
    if (item.type === 'commandExecution' && (item.status === 'failed' || (typeof item.exitCode === 'number' && item.exitCode !== 0))) failed++
  }
  return [text.trim() || 'ChatGPT hat ohne Antwort aufgehört.', files.size ? `Geänderte Dateien: ${[...files].join(', ')}` : '', failed ? `Fehlgeschlagene Befehle: ${failed}` : ''].filter(Boolean).join('\n\n')
}

export class CodexHost {
  private servers = new Map<string, Promise<Server>>()
  private threads = new Map<string, string>()
  private logins = new Map<string, () => void>()

  constructor(private d: CodexHostDeps) {}

  home(account: string): string {
    if (!/^[\w-]+$/.test(account)) throw new Error('Unbekanntes ChatGPT-Konto.')
    return join(this.d.dir, 'accounts', account)
  }

  async account(account: string): Promise<ChatgptLogin | null> {
    if (!this.d.pkg.binary()) return null
    return this.use(account, (s) => this.read(s))
  }

  async login(account: string): Promise<ChatgptLogin> {
    const install = await this.d.pkg.install()
    if (install.state !== 'ready') throw new Error(install.error ?? 'ChatGPT lässt sich auf diesem PC nicht einrichten.')
    return this.use(account, async (s) => {
      let loginId: string | null = null
      let off = () => {}
      let timer: ReturnType<typeof setTimeout> | undefined
      const done = new Promise<{ success: boolean; error: string | null }>((resolve) => {
        off = s.rpc.on<{ loginId: string | null; success: boolean; error: string | null }>('account/login/completed', (p) => {
          if (loginId === null || p.loginId === null || p.loginId === loginId) resolve(p)
        })
        timer = setTimeout(() => resolve({ success: false, error: 'Die Anmeldung wurde nicht abgeschlossen.' }), LOGIN_WAIT)
        this.logins.set(account, () => resolve({ success: false, error: 'Die Anmeldung wurde abgebrochen.' }))
      })
      try {
        const start = await s.rpc.request<{ loginId: string; authUrl: string }>('account/login/start', { type: 'chatgpt' })
        loginId = start.loginId
        await this.d.open(start.authUrl)
        const result = await Promise.race([done, s.closed])
        if (!result.success) {
          await s.rpc.request('account/login/cancel', { loginId }).catch(() => undefined)
          throw new Error(result.error ?? 'Die Anmeldung ist fehlgeschlagen.')
        }
        const info = await this.read(s)
        if (!info) throw new Error('Die Anmeldung ist fehlgeschlagen.')
        return info
      } finally {
        off()
        clearTimeout(timer)
        this.logins.delete(account)
      }
    })
  }

  cancelLogin(account: string): void {
    this.logins.get(account)?.()
  }

  async logout(account: string): Promise<void> {
    if (!this.d.pkg.binary()) return
    await this.use(account, (s) => s.rpc.request('account/logout'))
  }

  async forget(account: string): Promise<void> {
    await this.logout(account).catch(() => undefined)
    await this.stop(account)
    for (const key of this.threads.keys()) if (key.startsWith(`${account}:`)) this.threads.delete(key)
    await rm(this.home(account), { recursive: true, force: true })
  }

  async limits(account: string): Promise<UsageSnapshot | null> {
    if (!this.d.pkg.binary()) return null
    return this.use(account, async (s) => {
      if (!(await this.read(s))) return null
      const r = await s.rpc.request<{ rateLimits: CodexLimits }>('account/rateLimits/read')
      return snapshotOf(r.rateLimits)
    })
  }

  async execute(req: ExecuteRequest, hooks: ExecuteHooks): Promise<string> {
    const mode = sandboxFor(req.permission)
    if (!mode) throw new Error('Bei „Immer fragen“ arbeitet ChatGPT nicht mit.')
    if (!this.d.pkg.binary()) throw new Error('ChatGPT ist auf diesem PC noch nicht eingerichtet.')
    return this.use(req.account, async (s) => {
      if (!(await this.read(s))) throw new CodexLogin()
      const threadId = await this.thread(s, req, mode)
      if (s.runs.has(threadId)) throw new Error('ChatGPT arbeitet an diesem Auftrag schon.')
      let turnId: string | null = null
      let stopping = false
      const interrupt = () => {
        if (stopping) return
        stopping = true
        if (turnId) void s.rpc.request('turn/interrupt', { threadId, turnId }).catch(() => undefined)
      }
      const run: Execution = { hooks, items: new Map(), limits: {}, reservePct: req.reservePct, over: null, interrupt }
      let text = ''
      let lastError: CodexTurnError | null = null
      let finish: (turn: Turn) => void = () => {}
      const finished = new Promise<Turn>((resolve) => (finish = resolve))
      const offs = [
        s.rpc.on<{ threadId: string; item: CodexItem }>('item/started', (p) => p.threadId === threadId && this.step(run, p.item)),
        s.rpc.on<{ threadId: string; item: CodexItem }>('item/completed', (p) => {
          if (p.threadId !== threadId) return
          if (p.item.type === 'agentMessage') text = String(p.item.text ?? '')
          this.step(run, p.item)
        }),
        s.rpc.on<{ threadId: string; error: CodexTurnError; willRetry: boolean }>('error', (p) => p.threadId === threadId && !p.willRetry && (lastError = p.error)),
        s.rpc.on<{ threadId: string; turn: Turn }>('turn/completed', (p) => p.threadId === threadId && (turnId === null || p.turn.id === turnId) && finish(p.turn)),
      ]
      const abort = () => interrupt()
      hooks.signal.addEventListener('abort', abort, { once: true })
      s.runs.set(threadId, run)
      try {
        const started = await s.rpc.request<{ turn: Turn }>('turn/start', {
          threadId,
          input: [{ type: 'text', text: req.task, text_elements: [] }],
          cwd: req.cwd,
          approvalPolicy: mode.approvalPolicy,
          sandboxPolicy: sandboxPolicy(mode, req.roots),
        })
        turnId = started.turn.id
        if (stopping || hooks.signal.aborted) {
          stopping = false
          interrupt()
        }
        const turn = await Promise.race([finished, s.closed])
        if (run.over) throw new CodexLimit(run.over.resetsAt)
        if (turn.status === 'interrupted') throw new Error('Der Auftrag wurde abgebrochen.')
        if (turn.status === 'failed') {
          const error = turn.error ?? lastError
          if (isLimitError(error)) throw new CodexLimit(overLimit(run.limits, 0, Date.now())?.resetsAt ?? null)
          if (error?.codexErrorInfo === 'unauthorized') throw new CodexLogin()
          throw new Error(error?.message ?? 'ChatGPT ist gescheitert.')
        }
        return summary(text, run.items.values())
      } finally {
        hooks.signal.removeEventListener('abort', abort)
        s.runs.delete(threadId)
        for (const off of offs) off()
      }
    })
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.servers.keys()].map((account) => this.stop(account)))
  }

  private step(run: Execution, item: CodexItem) {
    run.items.set(item.id, item)
    const activity = codexActivity(item, Date.now())
    if (activity) run.hooks.activity(activity)
  }

  private async read(s: Server): Promise<ChatgptLogin | null> {
    const r = await s.rpc.request<{ account: { type: string; email?: string | null; planType?: string } | null }>('account/read', { refreshToken: false })
    return r.account?.type === 'chatgpt' ? { email: r.account.email ?? null, plan: r.account.planType ?? 'unknown' } : null
  }

  private async thread(s: Server, req: ExecuteRequest, mode: Sandbox): Promise<string> {
    const key = `${req.account}:${req.key}`
    const config: Record<string, unknown> = {
      web_search: req.web ? 'live' : 'disabled',
      ...(req.browser ? { 'mcp_servers.browser.command': req.browser.command, 'mcp_servers.browser.args': req.browser.args, 'mcp_servers.browser.env': req.browser.env, 'mcp_servers.browser.startup_timeout_sec': 60 } : {}),
    }
    const params = { cwd: req.cwd, sandbox: mode.sandbox, approvalPolicy: mode.approvalPolicy, config, developerInstructions: req.instructions }
    const known = this.threads.get(key)
    if (known && s.loaded.has(known)) return known
    if (known) {
      const resumed = await s.rpc.request('thread/resume', { threadId: known, ...params }).then(
        () => true,
        () => false,
      )
      if (resumed) {
        s.loaded.add(known)
        return known
      }
    }
    const started = await s.rpc.request<{ thread: { id: string } }>('thread/start', { ...params, dynamicTools: req.tools.map((t) => ({ type: 'function', ...t })) })
    const id = started.thread.id
    s.loaded.add(id)
    this.threads.set(key, id)
    return id
  }

  private async use<T>(account: string, fn: (s: Server) => Promise<T>): Promise<T> {
    const s = await this.server(account)
    s.busy++
    clearTimeout(s.idle)
    try {
      return await fn(s)
    } finally {
      s.busy--
      if (!s.busy) s.idle = setTimeout(() => void this.stop(account), IDLE)
    }
  }

  private server(account: string): Promise<Server> {
    const known = this.servers.get(account)
    if (known) return known
    const drop = () => this.servers.get(account) === created && this.servers.delete(account)
    const created: Promise<Server> = this.start(account, drop)
    this.servers.set(account, created)
    created.catch(drop)
    return created
  }

  private async start(account: string, onEnd: () => void): Promise<Server> {
    const bin = this.d.pkg.binary()
    if (!bin) throw new Error('ChatGPT ist auf diesem PC noch nicht eingerichtet.')
    const home = this.home(account)
    await mkdir(home, { recursive: true })
    const env = processEnv()
    const path = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
    const proc = this.d.spawn(bin.exe, ['app-server'], { ...env, CODEX_HOME: home, [path]: [bin.pathDir, env[path]].filter(Boolean).join(delimiter) })
    let end: () => void = () => {}
    const closed = new Promise<never>((_, reject) => (end = () => reject(new Error('ChatGPT wurde beendet.'))))
    closed.catch(() => undefined)
    const rpc = new Rpc(proc, () => {
      end()
      onEnd()
    })
    const s: Server = { rpc, busy: 0, loaded: new Set(), runs: new Map(), closed }
    this.route(s)
    try {
      await rpc.request('initialize', { clientInfo: { name: 'ensemble', title: 'Ensemble', version: this.d.version }, capabilities: { experimentalApi: true, requestAttestation: false } })
    } catch (e) {
      rpc.kill()
      throw e
    }
    rpc.notify('initialized')
    return s
  }

  private route(s: Server) {
    const runFor = (threadId: unknown) => s.runs.get(String(threadId))
    s.rpc.on<{ rateLimits: CodexLimits }>('account/rateLimits/updated', (p) => {
      const snapshot = snapshotOf(p.rateLimits)
      for (const run of s.runs.values()) {
        run.limits = { ...run.limits, ...snapshot }
        run.hooks.usage(snapshot)
        const over = overLimit(run.limits, run.reservePct, Date.now())
        if (over && !run.over) {
          run.over = over
          run.interrupt()
        }
      }
    })
    s.rpc.handle<{ threadId: string; itemId: string; approvalId?: string | null; command?: string | null; reason?: string | null }>('item/commandExecution/requestApproval', async (p) => {
      const run = runFor(p.threadId)
      const command = p.command ?? String(run?.items.get(p.itemId)?.command ?? '')
      const action = describeTool('Bash', { command })
      const allowed = run ? await run.hooks.approve(approvalFor(`codex-${p.itemId}-${p.approvalId ?? 'run'}`, 'Bash', { command, reason: p.reason ?? undefined }, { label: `chatgpt.${action.label}`, detail: action.detail })) : false
      return { decision: allowed ? 'accept' : 'decline' }
    })
    s.rpc.handle<{ threadId: string; itemId: string; reason?: string | null }>('item/fileChange/requestApproval', async (p) => {
      const run = runFor(p.threadId)
      const item = run?.items.get(p.itemId)
      const files = (Array.isArray(item?.changes) ? item.changes : []).map((c) => String(record(c).path))
      const step = item ? codexActivity(item, Date.now()) : null
      const allowed = run ? await run.hooks.approve(approvalFor(`codex-${p.itemId}`, 'Edit', { files, reason: p.reason ?? undefined }, { label: 'chatgpt.edit', detail: step?.detail ?? '' })) : false
      return { decision: allowed ? 'accept' : 'decline' }
    })
    s.rpc.handle<{ threadId: string; tool: string; arguments: unknown }>('item/tool/call', async (p) => {
      const run = runFor(p.threadId)
      if (!run) return { contentItems: [{ type: 'inputText', text: 'Dieser Auftrag ist beendet.' }], success: false }
      try {
        const out = await run.hooks.tool(p.tool, record(p.arguments))
        return { contentItems: out.map((c) => (c.type === 'text' ? { type: 'inputText', text: c.text } : { type: 'inputImage', imageUrl: `data:${c.mimeType};base64,${c.data}` })), success: true }
      } catch (e) {
        return { contentItems: [{ type: 'inputText', text: e instanceof Error ? e.message : String(e) }], success: false }
      }
    })
  }

  private async stop(account: string): Promise<void> {
    const pending = this.servers.get(account)
    this.servers.delete(account)
    const s = await pending?.catch(() => null)
    if (!s) return
    clearTimeout(s.idle)
    s.rpc.kill()
  }
}
