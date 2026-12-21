import { describeTool } from '../../src/core/activity'
import type { Activity, PermissionLevel, ToolSpec, UsageSnapshot, UsageWindowSnapshot } from '../../src/core/types'

export interface CodexItem {
  type: string
  id: string
  status?: string
  [key: string]: unknown
}

export interface CodexWindow {
  usedPercent: number
  windowDurationMins: number | null
  resetsAt: number | null
}

export interface CodexLimits {
  primary: CodexWindow | null
  secondary: CodexWindow | null
}

export interface CodexTurnError {
  message: string
  codexErrorInfo?: unknown
}

export interface Sandbox {
  sandbox: 'read-only' | 'workspace-write' | 'danger-full-access'
  approvalPolicy: 'never' | 'on-request'
  network: boolean
  browser: boolean
}

export const LOCKED_TOOLS = ['Bash', 'BashOutput', 'KillShell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']

const name = (path: unknown) => String(path ?? '').split(/[\\/]/).filter(Boolean).pop() ?? ''
const record = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

function describe(item: CodexItem): Pick<Activity, 'label' | 'detail'> | null {
  switch (item.type) {
    case 'commandExecution':
      return describeTool('Bash', { command: item.command })
    case 'fileChange': {
      const files = (Array.isArray(item.changes) ? item.changes : []).map((c) => name(record(c).path)).filter(Boolean)
      return { label: 'edit', detail: files.length > 3 ? `${files.slice(0, 3).join(', ')} +${files.length - 3}` : files.join(', ') }
    }
    case 'mcpToolCall':
      return describeTool(`mcp__${String(item.server)}__${String(item.tool)}`, record(item.arguments))
    case 'dynamicToolCall':
      return describeTool(`mcp__ensemble__${String(item.tool)}`, record(item.arguments))
    case 'webSearch':
      return describeTool('web_search', { query: item.query })
    case 'collabAgentToolCall':
      return describeTool('Task', { description: item.prompt })
    case 'imageView':
      return describeTool('Read', { file_path: item.path })
    default:
      return null
  }
}

export function codexActivity(item: CodexItem, at: number): Activity | null {
  const step = describe(item)
  if (!step) return null
  const status = item.status === undefined || item.status === 'inProgress' ? 'running' : item.status === 'completed' ? 'done' : 'error'
  return { id: `codex-${item.id}`, label: `chatgpt.${step.label}`, detail: step.detail, status, at }
}

const window = (w: CodexWindow): UsageWindowSnapshot => ({
  utilization: w.usedPercent,
  resets_at: w.resetsAt === null ? null : new Date(w.resetsAt < 1e12 ? w.resetsAt * 1000 : w.resetsAt).toISOString(),
})

export function snapshotOf(limits: CodexLimits | null | undefined): UsageSnapshot {
  const out: UsageSnapshot = {}
  const put = (w: CodexWindow | null | undefined, fallback: 'five_hour' | 'seven_day') => {
    if (!w) return
    const key = w.windowDurationMins === null ? fallback : w.windowDurationMins <= 24 * 60 ? 'five_hour' : 'seven_day'
    out[key] = window(w)
  }
  put(limits?.primary, 'five_hour')
  put(limits?.secondary, 'seven_day')
  return out
}

export function overLimit(s: UsageSnapshot, reservePct: number, now: number): { resetsAt: number | null } | null {
  const live = (w: UsageWindowSnapshot | null | undefined) => {
    if (!w || w.utilization === null) return null
    const resetsAt = w.resets_at ? Date.parse(w.resets_at) : null
    return resetsAt !== null && resetsAt <= now ? null : { utilization: w.utilization, resetsAt }
  }
  const five = live(s.five_hour)
  if (five && five.utilization >= 100) return { resetsAt: five.resetsAt }
  const week = live(s.seven_day)
  if (week && week.utilization >= 100 - reservePct) return { resetsAt: week.resetsAt }
  return null
}

export function isLimitError(error: CodexTurnError | null | undefined): boolean {
  return error?.codexErrorInfo === 'usageLimitExceeded' || error?.codexErrorInfo === 'rateLimitExceeded'
}

export function sandboxFor(level: PermissionLevel): Sandbox | null {
  switch (level) {
    case 'auto':
      return { sandbox: 'workspace-write', approvalPolicy: 'never', network: true, browser: true }
    case 'full':
      return { sandbox: 'danger-full-access', approvalPolicy: 'never', network: true, browser: true }
    case 'ask-risky':
      return { sandbox: 'read-only', approvalPolicy: 'on-request', network: false, browser: false }
    default:
      return null
  }
}

export function toolSchema(spec: ToolSpec): Record<string, unknown> {
  const entries = Object.entries(spec.input)
  return {
    type: 'object',
    properties: Object.fromEntries(entries.map(([key, p]) => [key, { type: p.type, description: p.description, ...(p.enum ? { enum: p.enum } : {}) }])),
    required: entries.filter(([, p]) => !p.optional).map(([key]) => key),
    additionalProperties: false,
  }
}
