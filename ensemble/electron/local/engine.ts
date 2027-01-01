import { app, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { getSessionInfo, query, type CanUseTool, type EffortLevel, type McpServerConfig, type Options, type Query } from '@anthropic-ai/claude-agent-sdk'
import { approvalFor, HAND_OVER } from '../../src/core/activity'
import type { Gear } from '../../src/core/cloud/protocol'
import { isFinal, mapSdkMessage, newSdkState } from '../../src/core/local/sdkEvents'
import type { Connector, PermissionLevel, RunEvent, ToolCall, UsageSnapshot } from '../../src/core/types'
import type { LocalRunRequest } from '../../src/platform/types'
import { CodexLimit, CodexLogin, type CodexHost, type DynamicTool, type StdioServer, type ToolContent } from '../codex/host'
import { LOCKED_TOOLS, sandboxFor, toolSchema } from '../codex/map'
import { desktopServers, ownPlugins } from '../pc'
import { browserOutput, browserServer, claimProfile, findBrowser } from './browser'
import { binary, claudeEnv, claudeHome } from './claude'
import { recordSpend, spentIn } from './costs'
import type { Logins } from './logins'
import { loadMoreTool, nativeTools } from './native'
import { extensionsText, sessionOptions, type Kit } from './options'
import { readPage } from './page'
import { captureScreen } from './screen'
import { withStudyFile } from './studyFile'
import { surroundings } from './surroundings'
import { Inbox, stages, type Talk } from './talk'
import { ensembleServer } from './tools'

interface Run extends Talk {
  abort: AbortController
  approvals: Map<string, (allow: boolean) => void>
  plugins: Set<string>
  query?: Query
  session?: string
  codexBrowser?: Promise<StdioServer | null>
}

type Executor = NonNullable<LocalRunRequest['executor']>

const DENIED = 'Der Mensch hat das abgelehnt.'
const SIGNED_OUT = 'Dieses Konto ist hier nicht angemeldet.'
const NO_BROWSER = 'Der Browser ist auf diesem PC noch nicht eingerichtet, es gibt weder Chrome noch Chromium. Braucht eine Aufgabe ihn, bitte den Menschen, ihn in Ensemble unter „Dieser PC“ zu installieren.'
const PLANNER =
  'ChatGPT arbeitet hier als dein Ausführer. Du planst, entscheidest und prüfst. Dateien schreiben, Befehle und Bildschirm übernimmt ChatGPT über das Werkzeug ausfuehren. Den Browser bedienst du selbst, wenn du seine Werkzeuge hast, sonst auch ChatGPT. Lesen und Suchen darfst du selbst. Gib jeden Auftrag vollständig, denn ChatGPT kennt das Gespräch nicht. Prüf das Ergebnis, bevor du dem Menschen antwortest, und schick bei Fehlern einen genauen Folgeauftrag.'
const EXECUTOR =
  'Du bist der Ausführer in Ensemble. Claude plant und schickt dir Aufträge, du setzt sie gründlich und selbstständig um. Rückfragen gehen nicht: entscheide vernünftig und nenne deine Annahmen. Lege fertige Ergebnisse für den Menschen mit add_output ab. Antworte am Ende knapp für Claude: was erledigt ist, welche Dateien, was offen oder fehlgeschlagen ist.'
const SEE_SCREEN: DynamicTool = {
  name: 'see_screen',
  description: 'Macht ein Bildschirmfoto dieses PCs. Nur nutzen, wenn du wirklich sehen musst, was gerade auf dem Bildschirm ist.',
  inputSchema: { type: 'object', properties: { screen: { type: 'string', enum: ['active', 'all'], description: 'active: der Bildschirm mit dem Fokus, all: alle' } }, additionalProperties: false },
}

function requireBinary() {
  const path = binary()
  if (!path) throw new Error('Claude Code ist noch nicht installiert.')
  return path
}

async function connectorServers(list: Connector[]): Promise<Record<string, McpServerConfig>> {
  const desktop = list.some((c) => c.source === 'claude-desktop') ? await desktopServers() : {}
  const entries = list.flatMap((c): [string, McpServerConfig][] => {
    if (c.source === 'claude-desktop') return desktop[c.name] ? [[c.name, desktop[c.name]]] : []
    if (c.transport === 'stdio') return c.command ? [[c.name, { type: 'stdio', command: c.command, args: c.args ?? [] }]] : []
    return c.url ? [[c.name, { type: c.transport, url: c.url }]] : []
  })
  return Object.fromEntries(entries)
}

const ASK_FIRST = new Set(['forget', 'see_screen', 'read_page'])
const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { linux: 'Linux', darwin: 'macOS', win32: 'Windows' }

const place = (cwd: string, more: string[]) => {
  const system = [SYSTEMS[process.platform] ?? process.platform, process.env.XDG_CURRENT_DESKTOP].filter(Boolean).join(', ')
  return `Dein Arbeitsordner ist ${cwd} (${system}).${more.length ? ` Dazu gehören: ${more.join(', ')}.` : ''}`
}

let webDir: Promise<string> | null = null
const webFiles = () => (webDir ??= mkdtemp(join(app.getPath('temp'), 'ensemble-web-')))

const alwaysAsk: Options['hooks'] = {
  PreToolUse: [
    {
      hooks: [
        async (input) =>
          'tool_name' in input && String(input.tool_name).startsWith('mcp__ensemble__')
            ? {}
            : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } },
      ],
    },
  ],
}

async function reload(run: Run) {
  if (!run.query) throw new Error('Die Sitzung startet noch.')
  const own = (await ownPlugins()).filter((p) => !run.plugins.has(p.path))
  const fresh = own.filter((p) => p.skillsOnly).map((p) => p.path)
  const held = own.filter((p) => !p.skillsOnly).map((p) => p.name)
  const loaded = await run.query.reloadPlugins(fresh.length ? { addPlugins: fresh.map((path) => ({ type: 'local' as const, path })) } : undefined)
  const skills = await run.query.reloadSkills()
  for (const path of fresh) run.plugins.add(path)
  const ok = loaded.plugins.filter((p) => run.plugins.has(p.path))
  const failed = [...run.plugins].filter((path) => !ok.some((p) => p.path === path)).map((path) => basename(path))
  return [
    `Neu geladen: ${skills.skills.length} Skills, Plugins: ${ok.map((p) => p.name).join(', ') || 'keine'}.`,
    failed.length ? `Nicht geladen: ${failed.join(', ')}, prüf .claude-plugin/plugin.json.` : '',
    held.length ? `Wartet auf Freigabe unter Verbindungen, weil mehr als Skills drin ist: ${held.join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function permissionOptions(level: PermissionLevel, ask: CanUseTool): Partial<Options> {
  if (level === 'full') return { permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true }
  if (level === 'auto') return { permissionMode: 'auto', canUseTool: ask }
  return { permissionMode: 'default', canUseTool: ask, hooks: level === 'ask-always' ? alwaysAsk : undefined }
}

const gearOf = (req: LocalRunRequest, full: boolean): Gear => (full ? (req.gear === 'all' ? 'all' : 'links') : 'lean')

export class LocalRuns {
  private runs = new Map<string, Run>()
  private profiles = new Map<string, number>()
  private claiming: Promise<unknown> = Promise.resolve()

  constructor(
    private emit: (runId: string, e: RunEvent) => void,
    private callTool: (runId: string, call: Omit<ToolCall, 'threadId'>) => Promise<string>,
    private outputDir: () => Promise<string>,
    private filesDir: () => Promise<string>,
    private logins: Logins,
    private codex: CodexHost | null = null,
  ) {}

  async start(req: LocalRunRequest): Promise<'started' | 'gone'> {
    const out = await this.outputDir()
    const [cwd = out, ...more] = req.folders
    if (req.resume && !(await getSessionInfo(req.resume, { dir: cwd }).catch(() => undefined))) return 'gone'
    const access = await this.logins.access(req)
    if (!access) {
      setImmediate(() => this.emit(req.runId, { type: 'error', message: SIGNED_OUT, account: 'authentication_failed' }))
      return 'started'
    }
    const run: Run = {
      inbox: new Inbox(),
      held: [],
      more: false,
      full: req.gear !== 'lean',
      abort: new AbortController(),
      approvals: new Map(),
      plugins: new Set([...req.plugins, ...(await ownPlugins()).filter((p) => p.skillsOnly).map((p) => p.path)]),
    }
    const ask: CanUseTool = (name, input, { toolUseID, signal }) =>
      new Promise((resolve) => {
        const answer = (allow: boolean) => {
          run.approvals.delete(toolUseID)
          resolve(allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: DENIED })
        }
        run.approvals.set(toolUseID, answer)
        signal.addEventListener('abort', () => answer(false), { once: true })
        this.emit(req.runId, { type: 'approval', approval: approvalFor(toolUseID, name, input) })
      })
    const mode = sandboxFor(req.permission)
    const exec = req.executor && this.codex && mode ? req.executor : null
    const roots = [...(req.folders.length ? [...more, out] : []), ...(req.browser ? [browserOutput()] : [])]
    const native = nativeTools({
      screen: req.screen && !exec,
      handOver: (instruction) => this.handOver(req.runId, run, instruction),
      reload: () => reload(run),
      page: async (url, part) => readPage(url, part, { dir: await webFiles(), fetch: (to, init) => net.fetch(to, init) }),
      execute: exec ? (task) => this.execute(req, run, exec, { cwd, roots, task }) : undefined,
    })
    const executable = requireBinary()
    const base = await spentIn(req.resume)
    const found = req.browser ? await findBrowser() : null
    const browses = !!found?.ready && !(exec && mode?.browser)
    const around = await surroundings(claudeHome().dir, [cwd, ...more])
    const kit: Kit = {
      system: req.system,
      notes: [found && !found.ready ? NO_BROWSER : '', exec ? PLANNER : ''].filter(Boolean),
      place: place(cwd, req.folders.length ? [...more, out] : []),
      guides: around.guides,
      rules: around.rules,
      locked: exec ? LOCKED_TOOLS : req.terminal ? [] : ['Bash'],
      servers: { ...(access.own ? await this.logins.servers(cwd) : {}), ...(await connectorServers(req.connectors)) },
      plugins: [...run.plugins],
    }
    const offer = extensionsText({ browser: browses, servers: Object.keys(kit.servers), plugins: [...kit.plugins.map((path) => basename(path)), ...around.rules.plugins.map((id) => id.split('@')[0])], skills: around.skills })
    const { hooks: asking, ...permission } = permissionOptions(req.permission, ask)
    const folders = [...(req.folders.length ? [...more, out] : []), await this.filesDir(), await webFiles()]
    const open = async (full: boolean) => {
      const { env, hooks, mcpServers, ...session } = sessionOptions(gearOf(req, full), kit)
      const browser = full && browses ? await browserServer(found, await this.claimProfile(req.runId), req.browser!.visible) : null
      const tools = full ? native : [...native, loadMoreTool(offer, () => (run.more = true))]
      const options: Options = {
        pathToClaudeCodeExecutable: executable,
        cwd,
        additionalDirectories: [...folders, ...(browser ? [browserOutput()] : [])],
        ...session,
        env: { ...claudeEnv(), ...access.env, ...env },
        includePartialMessages: true,
        resume: run.session ?? req.resume,
        maxBudgetUsd: req.budgetUsd ?? undefined,
        model: req.model,
        effort: req.effort as EffortLevel,
        ...permission,
        hooks: { ...asking, ...hooks },
        allowedTools: [...req.tools, ...tools].map((t) => t.name).filter((name) => !ASK_FIRST.has(name)).map((name) => `mcp__ensemble__${name}`),
        disallowedTools: [...kit.locked, 'mcp__browser__browser_run_code_unsafe'],
        mcpServers: { ...mcpServers, ensemble: ensembleServer(req.tools, (name, input) => this.ensembleTool(req.runId, cwd, name, input), tools), ...(browser ? { browser } : {}) },
        abortController: run.abort,
      }
      return (run.query = query({ prompt: run.inbox, options }))
    }
    this.runs.set(req.runId, run)
    run.inbox.push(req.prompt)
    void this.consume(req, run, stages(run, open, run.abort.signal), base)
    return 'started'
  }

  private async ensembleTool(runId: string, cwd: string, name: string, input: Record<string, unknown>): Promise<string> {
    const ready = await withStudyFile(name, input, cwd)
    return typeof ready === 'string' ? ready : this.callTool(runId, { name, input: ready })
  }

  private claimProfile(runId: string): Promise<number> {
    const next = this.claiming.then(async () => {
      const slot = await claimProfile(this.profiles.values())
      this.profiles.set(runId, slot)
      return slot
    })
    this.claiming = next.catch(() => {})
    return next
  }

  private async execute(req: LocalRunRequest, run: Run, exec: Executor, job: { cwd: string; roots: string[]; task: string }): Promise<string> {
    run.codexBrowser ??= this.codexBrowser(req)
    const browser = await run.codexBrowser
    const add = req.tools.find((t) => t.name === 'add_output')
    const tools = [...(add ? [{ name: add.name, description: add.description, inputSchema: toolSchema(add) }] : []), ...(req.screen ? [SEE_SCREEN] : [])]
    try {
      return await this.codex!.execute(
        { account: exec.account, key: run.session ?? req.resume ?? req.runId, ...job, permission: req.permission, reservePct: exec.reservePct, web: exec.web, browser, tools, instructions: EXECUTOR },
        {
          signal: run.abort.signal,
          activity: (activity) => this.emit(req.runId, { type: 'activity', activity }),
          approve: (approval) => this.ask(req.runId, run, approval),
          tool: (name, input) => this.codexTool(req, run, name, input),
          usage: (snapshot) => this.emit(req.runId, { type: 'usage', account: exec.account, snapshot }),
        },
      )
    } catch (e) {
      if (e instanceof CodexLogin) this.emit(req.runId, { type: 'executor-lost', account: exec.account, error: 'login' })
      else if (e instanceof CodexLimit) this.emit(req.runId, { type: 'limit-hit', resetsAt: e.resetsAt, account: exec.account })
      else throw e
      return ['ChatGPT fällt gerade aus. Ensemble hält die Arbeit an und plant sie neu ein. Mach jetzt nichts weiter.', e.done ? `Bis dahin hat ChatGPT erledigt:\n${e.done}` : ''].filter(Boolean).join('\n\n')
    }
  }

  private async codexBrowser(req: LocalRunRequest): Promise<StdioServer | null> {
    if (!req.browser || !sandboxFor(req.permission)?.browser) return null
    const found = await findBrowser()
    if (!found.ready) return null
    const server = await browserServer(found, await this.claimProfile(req.runId), req.browser.visible)
    return { command: server.command, args: server.args ?? [], env: server.env ?? {} }
  }

  private async codexTool(req: LocalRunRequest, run: Run, name: string, input: Record<string, unknown>): Promise<ToolContent[]> {
    if (name !== 'see_screen') return [{ type: 'text', text: await this.callTool(req.runId, { name, input }) }]
    const id = `codex-screen-${randomUUID()}`
    if (req.permission !== 'full' && !(await this.ask(req.runId, run, approvalFor(id, 'mcp__ensemble__see_screen', input, { label: 'chatgpt.app.see_screen', detail: '' })))) return [{ type: 'text', text: DENIED }]
    const shots = await captureScreen(input.screen !== 'all')
    return shots.map((data) => ({ type: 'image', data, mimeType: 'image/jpeg' }))
  }

  private ask(runId: string, run: Run, approval: ReturnType<typeof approvalFor>): Promise<boolean> {
    if (run.abort.signal.aborted) return Promise.resolve(false)
    return new Promise((resolve) => {
      run.approvals.set(approval.id, (allow) => {
        run.approvals.delete(approval.id)
        resolve(allow)
      })
      this.emit(runId, { type: 'approval', approval })
    })
  }

  private handOver(runId: string, run: Run, instruction: string) {
    return this.ask(runId, run, approvalFor(`handover-${randomUUID()}`, HAND_OVER, { instruction }, { label: 'app.hand_over', detail: instruction }))
  }

  private async consume(req: LocalRunRequest, run: Run, messages: AsyncIterable<unknown>, base: number) {
    const { runId } = req
    const state = newSdkState(base)
    let finished = false
    const report = (message: string) => {
      if (!finished && !run.abort.signal.aborted) this.emit(runId, { type: 'error', message })
    }
    try {
      for await (const raw of messages) {
        const events = mapSdkMessage(raw, state, Date.now())
        const { type, session_id } = raw as { type?: string; session_id?: string }
        if (type === 'result' && session_id && state.costUsd > 0) recordSpend(session_id, state.costUsd)
        for (const e of events) {
          if (e.type === 'session') run.session = e.sessionId
          if (e.type === 'done' && run.more) {
            run.inbox.close()
            continue
          }
          if (e.type === 'done' && run.held.length) {
            run.inbox.push(run.held.splice(0).join('\n\n'))
            continue
          }
          if (isFinal(e)) {
            finished = true
            run.more = false
            run.inbox.close()
          }
          this.emit(runId, e.type === 'tokens' ? { ...e, gear: gearOf(req, run.full) } : e)
        }
      }
      report('Claude Code wurde unerwartet beendet.')
    } catch (err) {
      report(err instanceof Error ? err.message : String(err))
    } finally {
      run.abort.abort()
      for (const answer of run.approvals.values()) answer(false)
      this.runs.delete(runId)
      this.profiles.delete(runId)
    }
  }

  steer(runId: string, text: string) {
    this.runs.get(runId)?.held.push(text)
  }

  stop(runId: string) {
    this.runs.get(runId)?.abort.abort()
  }

  approve(runId: string, approvalId: string, allow: boolean) {
    this.runs.get(runId)?.approvals.get(approvalId)?.(allow)
  }
}

export async function probe(logins: Logins, req: Pick<LocalRunRequest, 'kind' | 'secret' | 'login'>): Promise<UsageSnapshot | null> {
  const access = req.kind === 'api' ? null : await logins.access(req)
  if (!access) return null
  const inbox = new Inbox()
  const q = query({ prompt: inbox, options: { pathToClaudeCodeExecutable: requireBinary(), env: { ...claudeEnv(), ...access.env }, settingSources: [], persistSession: false } })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('Zeitüberschreitung beim Abfragen der Limits')), 30_000)))
  try {
    const usage = await Promise.race([q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), timeout])
    if (!usage.rate_limits_available || !usage.rate_limits) return null
    const { five_hour, seven_day, seven_day_opus, seven_day_sonnet } = usage.rate_limits
    return { five_hour, seven_day, seven_day_opus, seven_day_sonnet }
  } finally {
    clearTimeout(timer)
    inbox.close()
    q.close()
  }
}
