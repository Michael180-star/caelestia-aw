import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { getSessionInfo, query, type CanUseTool, type EffortLevel, type McpServerConfig, type Options, type Query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { approvalFor, HAND_OVER } from '../../src/core/activity'
import { isFinal, mapSdkMessage, newSdkState } from '../../src/core/local/sdkEvents'
import type { Connector, PermissionLevel, RunEvent, ToolCall, UsageSnapshot } from '../../src/core/types'
import type { LocalRunRequest } from '../../src/platform/types'
import { desktopServers, ownPlugins } from '../pc'
import { browserOutput, browserServer, claimProfile, findBrowser } from './browser'
import { binary } from './claude'
import { recordSpend, spentIn } from './costs'
import { nativeTools } from './native'
import { ensembleServer } from './tools'

class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = []
  private wake: (() => void) | null = null
  private closed = false

  push(text: string) {
    if (this.closed) return
    this.items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null })
    this.wake?.()
  }

  close() {
    this.closed = true
    this.wake?.()
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      const next = this.items.shift()
      if (next) yield next
      else if (this.closed) return
      else await new Promise<void>((resolve) => (this.wake = resolve))
    }
  }
}

interface Run {
  inbox: Inbox
  abort: AbortController
  held: string[]
  approvals: Map<string, (allow: boolean) => void>
  plugins: Set<string>
  query?: Query
}

const DENIED = 'Der Mensch hat das abgelehnt.'
const NO_BROWSER = 'Der Browser ist auf diesem PC noch nicht eingerichtet, es gibt weder Chrome noch Chromium. Braucht eine Aufgabe ihn, bitte den Menschen, ihn in Ensemble unter „Dieser PC“ zu installieren.'

function authEnv(kind: LocalRunRequest['kind'], secret: string | null) {
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `ensemble/${app.getVersion()}` }
  delete env.ANTHROPIC_API_KEY
  delete env.ANTHROPIC_AUTH_TOKEN
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  if (secret) env[kind === 'api' ? 'ANTHROPIC_API_KEY' : 'CLAUDE_CODE_OAUTH_TOKEN'] = secret
  return env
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

const ASK_FIRST = new Set(['forget', 'see_screen'])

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

export class LocalRuns {
  private runs = new Map<string, Run>()
  private profiles = new Map<string, number>()
  private claiming: Promise<unknown> = Promise.resolve()

  constructor(
    private emit: (runId: string, e: RunEvent) => void,
    private callTool: (runId: string, call: Omit<ToolCall, 'threadId'>) => Promise<string>,
    private outputDir: () => Promise<string>,
  ) {}

  async start(req: LocalRunRequest): Promise<'started' | 'gone'> {
    const out = await this.outputDir()
    const [cwd = out, ...more] = req.folders
    if (req.resume && !(await getSessionInfo(req.resume, { dir: cwd }).catch(() => undefined))) return 'gone'
    const run: Run = { inbox: new Inbox(), abort: new AbortController(), held: [], approvals: new Map(), plugins: new Set([...req.plugins, ...(await ownPlugins()).filter((p) => p.skillsOnly).map((p) => p.path)]) }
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
    const native = nativeTools({ screen: req.screen, handOver: (instruction) => this.handOver(req.runId, run, instruction), reload: () => reload(run) })
    const executable = requireBinary()
    const connectors = await connectorServers(req.connectors)
    const base = await spentIn(req.resume)
    const found = req.browser ? await findBrowser() : null
    const browser = req.browser && found?.ready ? await browserServer(found, await this.claimProfile(req.runId), req.browser.visible) : null
    const options: Options = {
      pathToClaudeCodeExecutable: executable,
      cwd,
      additionalDirectories: [...(req.folders.length ? [...more, out] : []), ...(browser ? [browserOutput()] : [])],
      env: authEnv(req.kind, req.secret),
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code', append: found && !found.ready ? `${req.system}\n\n${NO_BROWSER}` : req.system },
      includePartialMessages: true,
      resume: req.resume,
      maxBudgetUsd: req.budgetUsd ?? undefined,
      model: req.model,
      effort: req.effort as EffortLevel,
      ...permissionOptions(req.permission, ask),
      allowedTools: [...req.tools, ...native].map((t) => t.name).filter((name) => !ASK_FIRST.has(name)).map((name) => `mcp__ensemble__${name}`),
      disallowedTools: [...(req.terminal ? [] : ['Bash']), 'mcp__browser__browser_run_code_unsafe'],
      mcpServers: {
        ...connectors,
        ensemble: ensembleServer(req.tools, (name, input) => this.callTool(req.runId, { name, input }), native),
        ...(browser ? { browser } : {}),
      },
      plugins: [...run.plugins].map((path) => ({ type: 'local', path })),
      abortController: run.abort,
    }
    this.runs.set(req.runId, run)
    run.inbox.push(req.prompt)
    run.query = query({ prompt: run.inbox, options })
    void this.consume(req.runId, run, run.query, base)
    return 'started'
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

  private handOver(runId: string, run: Run, instruction: string) {
    return new Promise<boolean>((resolve) => {
      const id = `handover-${randomUUID()}`
      run.approvals.set(id, (done) => {
        run.approvals.delete(id)
        resolve(done)
      })
      this.emit(runId, { type: 'approval', approval: approvalFor(id, HAND_OVER, { instruction }, { label: 'app.hand_over', detail: instruction }) })
    })
  }

  private async consume(runId: string, run: Run, messages: AsyncIterable<unknown>, base: number) {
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
          if (e.type === 'done' && run.held.length) {
            run.inbox.push(run.held.splice(0).join('\n\n'))
            continue
          }
          if (isFinal(e)) {
            finished = true
            run.inbox.close()
          }
          this.emit(runId, e)
        }
      }
      report('Claude Code wurde unerwartet beendet.')
    } catch (err) {
      report(err instanceof Error ? err.message : String(err))
    } finally {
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

export async function probe(kind: LocalRunRequest['kind'], secret: string | null): Promise<UsageSnapshot | null> {
  if (kind === 'api') return null
  const inbox = new Inbox()
  const q = query({ prompt: inbox, options: { pathToClaudeCodeExecutable: requireBinary(), env: authEnv(kind, secret), settingSources: [], persistSession: false } })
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
