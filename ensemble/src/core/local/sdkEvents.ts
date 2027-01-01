import type { RunEvent, TokenUse } from '../types'
import { describeTool } from '../activity'
import { normalizeRateLimit, type RawRateLimit } from '../limits'

interface SdkMapState {
  costUsd: number
  resetsAt: number | null
  tools: Set<string>
  calls: Set<string>
  size: number
}

export function newSdkState(costUsd = 0): SdkMapState {
  return { costUsd, resetsAt: null, tools: new Set(), calls: new Set(), size: 0 }
}

interface RawUse {
  input_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
  output_tokens?: number
}

const readUse = (u: RawUse, calls: number): TokenUse => ({ input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0, calls })

export function isFinal(e: RunEvent): boolean {
  return e.type === 'done' || e.type === 'error' || e.type === 'limit-hit' || e.type === 'budget'
}

type Block = { type: string; id?: string; text?: string; name?: string; input?: unknown; tool_use_id?: string; is_error?: boolean }
type Sdk = {
  type: string
  subtype?: string
  session_id?: string
  error?: string
  message?: { id?: string; content?: Block[] | string; usage?: RawUse }
  usage?: RawUse
  event?: { type?: string; delta?: { type?: string; text?: string } }
  rate_limit_info?: RawRateLimit
  total_cost_usd?: number
  result?: string
  is_error?: boolean
  api_error_status?: number | null
  errors?: string[]
  parent_tool_use_id?: string | null
}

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
      if (m.error === 'rate_limit') return [{ type: 'limit-hit', resetsAt: s.resetsAt }]
      const blocks = Array.isArray(m.message?.content) ? m.message.content : []
      const text = blocks.filter((b) => b.type === 'text' && b.text?.trim()).map((b) => b.text).join('')
      if (m.error && FATAL_ERRORS.has(m.error)) return [{ type: 'error', message: text || m.error, account: m.error }]
      if (m.parent_tool_use_id) return []
      if (m.message?.id && m.message.usage) {
        const { input, cacheRead, cacheWrite } = readUse(m.message.usage, 1)
        s.calls.add(m.message.id)
        s.size = input + cacheRead + cacheWrite
      }
      const out: RunEvent[] = []
      if (text) out.push({ type: 'text', text })
      for (const b of blocks) {
        if (b.type !== 'tool_use' || !b.id || b.name === 'ToolSearch') continue
        s.tools.add(b.id)
        out.push({ type: 'activity', activity: { id: b.id, ...describeTool(b.name ?? '', (b.input ?? {}) as Record<string, unknown>), status: 'running', at: now } })
      }
      return out
    }
    case 'user': {
      const blocks = Array.isArray(m.message?.content) ? m.message.content : []
      return blocks
        .filter((b) => b.type === 'tool_result' && b.tool_use_id && s.tools.has(b.tool_use_id))
        .map((b): RunEvent => ({ type: 'activity', activity: { id: b.tool_use_id!, label: '', status: b.is_error ? 'error' : 'done', at: now } }))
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
      const spent = total - (total < s.costUsd ? 0 : s.costUsd)
      if (spent > 0) out.push({ type: 'cost', usd: spent })
      s.costUsd = total
      if (m.usage && s.size) out.push({ type: 'tokens', use: readUse(m.usage, s.calls.size), size: s.size })
      s.calls.clear()
      if (m.api_error_status === 429) return [...out, { type: 'limit-hit', resetsAt: s.resetsAt }]
      if (m.subtype === 'error_max_budget_usd') return [...out, { type: 'budget' }]
      if (m.subtype === 'success' && !m.is_error) return [...out, { type: 'done', text: m.result ?? '' }]
      return [...out, { type: 'error', message: m.errors?.join('; ') || m.result || m.subtype || 'Claude Code hat abgebrochen' }]
    }
    default:
      return []
  }
}
