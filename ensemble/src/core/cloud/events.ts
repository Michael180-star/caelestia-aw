import type { Approval, RunEvent } from '../types'
import { describeTool } from '../activity'

export interface CloudEvent {
  id: string
  type: string
  processed_at?: string | null
  [key: string]: unknown
}

export interface MapState {
  costCents: number
  text: string[]
  lastError: string | null
  toolNames: Map<string, string>
}

export function newMapState(costCents = 0): MapState {
  return { costCents, text: [], lastError: null, toolNames: new Map() }
}

const textOf = (content: unknown) =>
  Array.isArray(content)
    ? content
        .filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
    : ''

export function approvalFor(e: CloudEvent): Approval {
  const name = String(e.name ?? 'tool')
  const input = (e.input ?? {}) as Record<string, unknown>
  const { label, detail } = describeTool(name, input)
  return { id: e.id, tool: name, summary: detail ? `${label}: ${detail}` : label, detail: JSON.stringify(input, null, 2).slice(0, 4000), state: 'pending' }
}

export function mapCloudEvent(e: CloudEvent, s: MapState, now: number): RunEvent[] {
  switch (e.type) {
    case 'agent.message': {
      const text = textOf(e.content)
      if (!text.trim()) return []
      s.text.push(text)
      return [{ type: 'text', text }]
    }
    case 'agent.tool_use':
    case 'agent.mcp_tool_use':
    case 'agent.custom_tool_use': {
      const input = (e.input ?? {}) as Record<string, unknown>
      const name = String(e.name ?? '')
      const described = e.type === 'agent.custom_tool_use' ? { label: `app.${name}`, detail: '' } : describeTool(e.type === 'agent.mcp_tool_use' ? `mcp__${e.mcp_server_name}__${name}` : name, input)
      s.toolNames.set(e.id, name)
      const denied = e.evaluated_permission === 'deny'
      const out: RunEvent[] = [{ type: 'activity', activity: { id: e.id, ...described, status: denied ? 'error' : 'running', at: now } }]
      if (e.evaluated_permission === 'ask') out.push({ type: 'approval', approval: approvalFor(e) })
      return out
    }
    case 'agent.tool_result':
    case 'agent.mcp_tool_result': {
      const id = String(e.tool_use_id ?? e.mcp_tool_use_id ?? '')
      if (!s.toolNames.has(id)) return []
      return [{ type: 'activity', activity: { id, label: '', status: e.is_error ? 'error' : 'done', at: now } }]
    }
    case 'user.custom_tool_result': {
      const id = String(e.custom_tool_use_id ?? '')
      if (!s.toolNames.has(id)) return []
      return [{ type: 'activity', activity: { id, label: '', status: e.is_error ? 'error' : 'done', at: now } }]
    }
    case 'session.usage': {
      const usage = e.usage as { list_cost?: { amount?: string } } | undefined
      const cents = Number(usage?.list_cost?.amount ?? NaN)
      if (!Number.isFinite(cents) || cents <= s.costCents) return []
      const delta = (cents - s.costCents) / 100
      s.costCents = cents
      return [{ type: 'cost', usd: delta }]
    }
    case 'session.error': {
      const error = e.error as { type?: string; message?: string } | undefined
      s.lastError = error?.message || error?.type || 'Fehler in der Cloud-Session'
      return []
    }
    case 'session.status_idle': {
      const reason = (e.stop_reason as { type?: string } | undefined)?.type
      if (reason === 'requires_action') return []
      if (reason === 'budget_reached') return [{ type: 'budget' }]
      if (reason === 'retries_exhausted') return [{ type: 'error', message: s.lastError ?? 'Die Cloud hat nach mehreren Versuchen aufgegeben.' }]
      return [{ type: 'done', text: s.text.join('\n\n') }]
    }
    case 'session.status_terminated':
      return s.lastError ? [{ type: 'error', message: s.lastError }] : [{ type: 'done', text: s.text.join('\n\n') }]
    default:
      return []
  }
}
