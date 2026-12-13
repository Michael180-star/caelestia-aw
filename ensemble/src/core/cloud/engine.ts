import Anthropic from '@anthropic-ai/sdk'
import type { CloudIds, OutputKind, RunEvent, Settings, ToolCall } from '../types'
import type { EngineAdapter, EngineRun, EngineStart } from '../runner'
import { cloudClient, isAuthError, type Client } from './client'
import { customTools, sessionResources, toolset } from './setup'
import { mapCloudEvent, newMapState, type CloudEvent } from './events'

export interface CloudDeps {
  fetch: typeof fetch
  ids(): CloudIds | null
  settings(): Settings
  knownOutputs(): Set<string>
  pollMs?: number
}

const cents = (usd: number) => String(Math.max(1, Math.round(usd * 100)))
export const BETA_FILES = ['managed-agents-2026-04-01'] as const

const KIND_BY_EXT: Record<string, OutputKind> = {
  md: 'document', docx: 'document', pdf: 'document', txt: 'document',
  xlsx: 'sheet', csv: 'sheet', pptx: 'deck', html: 'site', png: 'image', jpg: 'image', jpeg: 'image', svg: 'image',
  ts: 'code', js: 'code', py: 'code', json: 'code', zip: 'other',
}

export function outputKind(name: string): OutputKind {
  return KIND_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'other'
}

function userMessage(text: string) {
  return { type: 'user.message' as const, content: [{ type: 'text' as const, text }] }
}

async function createSession(client: Client, ids: CloudIds, req: EngineStart, settings: Settings) {
  const params = {
    agent: {
      type: 'agent_with_overrides' as const,
      id: ids.agentId,
      model: { id: req.model, effort: req.effort },
      system: req.system,
      tools: [toolset(settings), ...customTools()],
    },
    environment_id: ids.environmentId,
    title: req.taskId ? 'Ensemble · Aufgabe' : 'Ensemble',
    resources: sessionResources(ids),
    budget: { type: 'limit' as const, max_list_cost: { amount: cents(settings.taskBudgetUsd), currency: 'USD' as const } },
    metadata: { app: 'ensemble', job: req.jobId },
  }
  try {
    return await client.beta.sessions.create({ ...params, async_tools: { type: 'enabled' } })
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status === 400 && JSON.stringify(e.error).includes('async_tools_unsupported')) {
      return client.beta.sessions.create(params)
    }
    throw e
  }
}

async function latestEvents(client: Client, sessionId: string): Promise<CloudEvent[]> {
  const page = await client.beta.sessions.events.list(sessionId, { order: 'desc', limit: 50 })
  return page.data as unknown as CloudEvent[]
}

export class CloudEngine implements EngineAdapter {
  constructor(private deps: CloudDeps) {}

  async start(req: EngineStart, emit: (e: RunEvent) => void, onTool: (call: ToolCall) => Promise<string>): Promise<EngineRun> {
    const ids = this.deps.ids()
    if (!ids || !req.secret) throw new Error('Cloud ist nicht eingerichtet.')
    const settings = this.deps.settings()
    const client = cloudClient(req.secret, this.deps.fetch)
    const seen = new Set<string>()
    let cursor: string | null = null
    let sessionId = req.resume ?? null
    const map = newMapState()
    const unanswered: CloudEvent[] = []

    if (sessionId) {
      const session = await client.beta.sessions.retrieve(sessionId).catch(() => null)
      if (!session || session.status === 'terminated' || session.archived_at) sessionId = null
      else {
        const spent = Number(session.usage?.list_cost?.amount ?? 0)
        map.costCents = spent
        if (session.budget && Number(session.budget.max_list_cost.amount) <= spent + 5) {
          await client.beta.sessions.update(sessionId, { budget: { type: 'limit', max_list_cost: { amount: String(spent + Number(cents(settings.taskBudgetUsd))), currency: 'USD' } } })
        }
        const recent = await latestEvents(client, sessionId)
        for (const e of recent) seen.add(e.id)
        cursor = recent.find((e) => e.processed_at)?.processed_at ?? null
        const answered = new Set(recent.filter((e) => e.type === 'user.custom_tool_result').map((e) => String(e.custom_tool_use_id)))
        if (req.attach) unanswered.push(...recent.filter((e) => e.type === 'agent.custom_tool_use' && e.evaluated_permission !== 'deny' && e.evaluated_permission !== 'ask' && !answered.has(e.id)))
        if (!req.attach) await client.beta.sessions.events.send(sessionId, { events: [userMessage(req.prompt)] })
      }
    }
    if (!sessionId) {
      const session = await createSession(client, ids, req, settings)
      sessionId = session.id
      await client.beta.sessions.events.send(sessionId, { events: [userMessage(req.prompt)] })
    }
    const id = sessionId
    emit({ type: 'session', sessionId: id })

    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const approvals = new Map<string, CloudEvent>()
    const started = new Set<string>()
    const held: string[] = []

    const runTool = async (e: CloudEvent) => {
      if (started.has(e.id)) return
      started.add(e.id)
      let text: string
      let isError = false
      try {
        text = await onTool({ name: String(e.name), input: (e.input ?? {}) as Record<string, unknown>, threadId: req.threadId, taskId: req.taskId })
      } catch (err) {
        text = `${String(e.name)} fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
        isError = true
      }
      await client.beta.sessions.events.send(id, {
        events: [{ type: 'user.custom_tool_result', custom_tool_use_id: e.id, content: [{ type: 'text', text }], is_error: isError }],
      })
    }

    const collectOutputs = async () => {
      const known = this.deps.knownOutputs()
      const files = await client.beta.files.list({ scope_id: id, betas: [...BETA_FILES] }).catch(() => null)
      for (const f of files?.data ?? []) {
        if (!f.downloadable || known.has(f.id)) continue
        emit({ type: 'output', output: { name: f.filename, kind: outputKind(f.filename), where: { type: 'cloud', fileId: f.id, sessionId: id }, taskId: req.taskId } })
      }
    }

    const handle = async (e: CloudEvent) => {
      if (e.type === 'agent.custom_tool_use') {
        if (e.evaluated_permission === 'ask') approvals.set(e.id, e)
        else if (e.evaluated_permission !== 'deny') void runTool(e)
      }
      if (e.type === 'user.tool_confirmation' && e.result === 'allow') {
        const call = approvals.get(String(e.tool_use_id))
        if (call?.type === 'agent.custom_tool_use') void runTool(call)
      }
      for (const out of mapCloudEvent(e, map, Date.now())) {
        if (out.type === 'approval') approvals.set(out.approval.id, approvals.get(out.approval.id) ?? e)
        if (out.type === 'done' && held.length) {
          await client.beta.sessions.events.send(id, { events: [userMessage(held.splice(0).join('\n\n'))] })
          continue
        }
        if (out.type === 'done') {
          await collectOutputs()
          stopped = true
        }
        if (out.type === 'error' || out.type === 'budget') stopped = true
        emit(out)
      }
    }

    const poll = async () => {
      timer = null
      if (stopped) return
      try {
        const params = cursor ? { order: 'asc' as const, limit: 200, 'created_at[gte]': new Date(Date.parse(cursor) - 2000).toISOString() } : { order: 'asc' as const, limit: 200 }
        const page = await client.beta.sessions.events.list(id, params)
        for (const e of page.data as unknown as CloudEvent[]) {
          if (seen.has(e.id) || !e.processed_at) continue
          seen.add(e.id)
          cursor = e.processed_at
          await handle(e)
          if (stopped) return
        }
      } catch (err) {
        if (err instanceof Anthropic.APIError && (err.status === 401 || err.status === 403 || err.status === 404)) {
          stopped = true
          emit({ type: 'error', message: err.message, account: isAuthError(err) ? 'authentication_failed' : undefined })
          return
        }
      }
      if (!stopped) timer = setTimeout(poll, this.deps.pollMs ?? 1200)
    }
    for (const e of unanswered) void runTool(e)
    void poll()

    return {
      steer: (text) => void held.push(text),
      stop: () => {
        if (stopped) return
        stopped = true
        if (timer) clearTimeout(timer)
        void client.beta.sessions.events.send(id, { events: [{ type: 'user.interrupt' }] }).catch(() => undefined)
      },
      approve: (approvalId, allow) => {
        void client.beta.sessions.events.send(id, {
          events: [{ type: 'user.tool_confirmation', tool_use_id: approvalId, result: allow ? 'allow' : 'deny', ...(allow ? {} : { deny_message: 'Der Mensch hat das abgelehnt.' }) }],
        })
      },
    }
  }
}
