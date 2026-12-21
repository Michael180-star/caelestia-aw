import { describe, expect, it } from 'vitest'
import { codexActivity, isLimitError, LOCKED_TOOLS, overLimit, sandboxFor, snapshotOf, toolSchema } from './map'

const at = 1_000

describe('codexActivity', () => {
  it('shows each Codex step with the ChatGPT prefix and the step state', () => {
    expect(codexActivity({ type: 'commandExecution', id: 'c1', command: 'npm test', status: 'inProgress' }, at)).toEqual({ id: 'codex-c1', label: 'chatgpt.bash', detail: 'npm test', status: 'running', at })
    expect(codexActivity({ type: 'fileChange', id: 'f1', status: 'completed', changes: [{ path: '/a/b/plan.md' }, { path: 'c.ts' }] }, at)).toMatchObject({ label: 'chatgpt.edit', detail: 'plan.md, c.ts', status: 'done' })
    expect(codexActivity({ type: 'webSearch', id: 'w1', query: 'Wetter Wien' }, at)).toMatchObject({ label: 'chatgpt.web_search', detail: 'Wetter Wien', status: 'running' })
    expect(codexActivity({ type: 'mcpToolCall', id: 'b1', server: 'browser', tool: 'browser_navigate', arguments: { url: 'https://orf.at/news' }, status: 'failed' }, at)).toMatchObject({ label: 'chatgpt.browser', detail: 'orf.at', status: 'error' })
    expect(codexActivity({ type: 'dynamicToolCall', id: 'd1', tool: 'add_output', arguments: {}, status: 'completed' }, at)).toMatchObject({ label: 'chatgpt.app.add_output', status: 'done' })
    expect(codexActivity({ type: 'commandExecution', id: 'c2', command: 'rm -rf x', status: 'declined' }, at)).toMatchObject({ status: 'error' })
  })

  it('leaves out what is not a step', () => {
    expect(codexActivity({ type: 'agentMessage', id: 'm1', text: 'fertig' }, at)).toBeNull()
    expect(codexActivity({ type: 'reasoning', id: 'r1' }, at)).toBeNull()
    expect(codexActivity({ type: 'userMessage', id: 'u1' }, at)).toBeNull()
  })
})

describe('snapshotOf', () => {
  it('sorts the windows by their length', () => {
    const s = snapshotOf({ primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1_800_000_000 }, secondary: { usedPercent: 71, windowDurationMins: 10_080, resetsAt: 1_800_500_000 } })
    expect(s).toEqual({
      five_hour: { utilization: 42, resets_at: new Date(1_800_000_000_000).toISOString() },
      seven_day: { utilization: 71, resets_at: new Date(1_800_500_000_000).toISOString() },
    })
  })

  it('takes a lone weekly window as the week', () => {
    expect(snapshotOf({ primary: { usedPercent: 10, windowDurationMins: 10_080, resetsAt: null }, secondary: null })).toEqual({ seven_day: { utilization: 10, resets_at: null } })
    expect(snapshotOf(null)).toEqual({})
  })
})

describe('overLimit', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  const iso = (ms: number) => new Date(ms).toISOString()
  it('stops at the full five hours or at the share of the week Ensemble may use', () => {
    expect(overLimit({ five_hour: { utilization: 100, resets_at: iso(now + 60_000) } }, 10, now)).toEqual({ resetsAt: now + 60_000 })
    expect(overLimit({ seven_day: { utilization: 91, resets_at: iso(now + 3_600_000) } }, 10, now)).toEqual({ resetsAt: now + 3_600_000 })
    expect(overLimit({ seven_day: { utilization: 89, resets_at: iso(now + 3_600_000) }, five_hour: { utilization: 99, resets_at: null } }, 10, now)).toBeNull()
  })

  it('ignores windows that have already reset', () => {
    expect(overLimit({ five_hour: { utilization: 100, resets_at: iso(now - 1) } }, 10, now)).toBeNull()
  })
})

describe('isLimitError', () => {
  it('knows the usage limit errors', () => {
    expect(isLimitError({ message: 'x', codexErrorInfo: 'usageLimitExceeded' })).toBe(true)
    expect(isLimitError({ message: 'x', codexErrorInfo: 'rateLimitExceeded' })).toBe(true)
    expect(isLimitError({ message: 'x', codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 429 } } })).toBe(false)
    expect(isLimitError(null)).toBe(false)
  })
})

describe('sandboxFor', () => {
  it('follows the permission level', () => {
    expect(sandboxFor('auto')).toEqual({ sandbox: 'workspace-write', approvalPolicy: 'never', network: true, browser: true })
    expect(sandboxFor('full')).toEqual({ sandbox: 'danger-full-access', approvalPolicy: 'never', network: true, browser: true })
    expect(sandboxFor('ask-risky')).toEqual({ sandbox: 'read-only', approvalPolicy: 'on-request', network: false, browser: false })
    expect(sandboxFor('ask-always')).toBeNull()
  })
})

describe('LOCKED_TOOLS', () => {
  it('takes the doing away from Claude and keeps the reading', () => {
    for (const tool of ['Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']) expect(LOCKED_TOOLS).toContain(tool)
    for (const tool of ['Read', 'Grep', 'Glob', 'WebSearch']) expect(LOCKED_TOOLS).not.toContain(tool)
  })
})

describe('toolSchema', () => {
  it('turns an Ensemble tool into a JSON schema', () => {
    const spec = { name: 'add_output', description: 'Ablegen', input: { path: { type: 'string' as const, description: 'Pfad' }, kind: { type: 'string' as const, description: 'Art', enum: ['document', 'code'], optional: true } } }
    expect(toolSchema(spec)).toEqual({
      type: 'object',
      properties: { path: { type: 'string', description: 'Pfad' }, kind: { type: 'string', description: 'Art', enum: ['document', 'code'] } },
      required: ['path'],
      additionalProperties: false,
    })
  })
})
