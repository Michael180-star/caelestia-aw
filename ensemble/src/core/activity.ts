import type { Activity, Approval } from './types'

const base = (p: unknown) => (typeof p === 'string' ? p.split(/[\\/]/).filter(Boolean).pop() ?? p : '')
const short = (s: unknown, n = 70) => {
  const text = typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : ''
  return text.length > n ? `${text.slice(0, n - 1)}…` : text
}
const host = (u: unknown) => {
  try {
    return new URL(String(u)).host
  } catch {
    return short(u, 40)
  }
}

const KINDS: Record<string, (i: Record<string, unknown>) => string> = {
  bash: (i) => short(i.command ?? i.cmd),
  read: (i) => base(i.file_path ?? i.path),
  write: (i) => base(i.file_path ?? i.path),
  edit: (i) => base(i.file_path ?? i.path),
  multiedit: (i) => base(i.file_path ?? i.path),
  notebookedit: (i) => base(i.notebook_path),
  glob: (i) => short(i.pattern),
  grep: (i) => short(i.pattern),
  web_search: (i) => short(i.query),
  websearch: (i) => short(i.query),
  web_fetch: (i) => host(i.url),
  webfetch: (i) => host(i.url),
  task: (i) => short(i.description),
  agent: (i) => short(i.description),
  todowrite: () => '',
}

const ALIASES: Record<string, string> = {
  multiedit: 'edit',
  notebookedit: 'edit',
  websearch: 'web_search',
  webfetch: 'web_fetch',
  agent: 'task',
}

export function describeTool(name: string, input: Record<string, unknown>): Pick<Activity, 'label' | 'detail'> {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  if (mcp) return mcp[1] === 'ensemble' ? { label: `app.${mcp[2]}`, detail: '' } : { label: 'mcp', detail: `${mcp[1]} · ${mcp[2]}` }
  const key = name.toLowerCase()
  const detail = KINDS[key]?.(input)
  if (detail !== undefined) return { label: ALIASES[key] ?? key, detail }
  return { label: 'tool', detail: name }
}

export function approvalFor(id: string, name: string, input: Record<string, unknown>): Approval {
  const { label, detail } = describeTool(name, input)
  return { id, tool: name, summary: detail ? `${label}: ${detail}` : label, detail: JSON.stringify(input, null, 2).slice(0, 4000), state: 'pending' }
}
