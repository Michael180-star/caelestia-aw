import type { RunEvent } from '../types'
import { describeTool } from '../activity'
import { normalizeRateLimit, type RawRateLimit } from '../limits'

export interface SdkMapState {
  costUsd: number
  resetsAt: number | null
  pendingTurns: number
  tools: Set<string>
}

export function newSdkState(): SdkMapState {
  return { costUsd: 0, resetsAt: null, pendingTurns: 1, tools: new Set() }
}

type Block = { type: string; id?: string; text?: string; name?: string; input?: unknown; tool_use_id?: string; is_error?: boolean }
type Sdk = {
  type: string
  subtype?: string
  session_id?: string
  error?: string
  message?: { content?: Block[] | string }
  event?: { type?: string; delta?: { type?: string; text?: string } }
  rate_limit_info?: RawRateLimit
  total_cost_usd?: number
  result?: string
  is_error?: boolean
  api_error_status?: number | null
  errors?: string[]
  parent_tool_use_id?: string | null
}

const LIMIT_ERRORS = new Set(['rate_limit'])
const FATAL_ERRORS = new Set(['authentication_failed', 'oauth_org_not_allowed', 'account_on_hold', 'billing_error', 'verification_required'])

export function mapSdkMessage(raw: unknown, s: SdkMapState, now: number): RunEvent[] {
  const m = raw as Sdk
  switch (m.type) {
    case 'system':
      return m.subtype === 'init' && m.session_id ? [{ type: 'session', sessionId: m.session_id }] : []
    case 'stream_event': {
      const d = m.event?.delta
      if (m.parent_tool_use_id || m.event?.type !== 'content_block_delta' || d?.type !== 'text_delta' || !d.text) return []
      return [{ type: 'text', text: d.text, delta: true }]
    }
    case 'assistant': {
      if (m.error && LIMIT_ERRORS.has(m.error)) return [{ type: 'limit-hit', resetsAt: s.resetsAt }]
      if (m.error && FATAL_ERRORS.has(m.error)) return [{ type: 'error', message: m.error }]
      if (m.parent_tool_use_id) return []
      const out: RunEvent[] = []
      const blocks = Array.isArray(m.message?.content) ? m.message.content : []
      const text = blocks.filter((b) => b.type === 'text' && b.text?.trim()).map((b) => b.text).join('')
      if (text) out.push({ type: 'text', text })
      for (const b of blocks) {
        if (b.type !== 'tool_use' || !b.id) continue
        s.tools.add(b.id)
        out.push({ type: 'activity', activity: { id: b.id, ...describeTool(b.name ?? '', (b.input ?? {}) as Record<string, unknown>), status: 'running', at: now } })
      }
      return out
    }
    case 'user': {
      const blocks = Array.isArray(m.message?.content) ? m.message.content : []
      return blocks
        .filter((b) => b.type === 'tool_result' && b.tool_use_id && s.tools.has(b.tool_use_id))
        .map((b) => ({ type: 'activity', activity: { id: b.tool_use_id!, label: '', status: b.is_error ? 'error' : 'done', at: now } }) as RunEvent)
    }
    case 'rate_limit_event': {
      if (!m.rate_limit_info) return []
      const info = normalizeRateLimit(m.rate_limit_info)
      if (info.resetsAt) s.resetsAt = info.resetsAt
      return [{ type: 'rate-limit', info }]
    }
    case 'result': {
      const out: RunEvent[] = []
      const total = m.total_cost_usd ?? s.costUsd
      if (total > s.costUsd) out.push({ type: 'cost', usd: total - s.costUsd })
      s.costUsd = total
      s.pendingTurns = Math.max(0, s.pendingTurns - 1)
      if (m.api_error_status === 429) return [...out, { type: 'limit-hit', resetsAt: s.resetsAt }]
      if (m.subtype === 'success' && !m.is_error) {
        if (s.pendingTurns === 0) out.push({ type: 'done', text: m.result ?? '' })
        return out
      }
      return [...out, { type: 'error', message: m.errors?.join('; ') || m.result || m.subtype || 'Claude Code hat abgebrochen' }]
    }
    default:
      return []
  }
}
