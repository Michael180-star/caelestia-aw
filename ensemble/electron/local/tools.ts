import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { ToolSpec } from '../../src/core/types'
import { LOAD_MORE } from './options'

function shape(spec: ToolSpec) {
  return Object.fromEntries(
    Object.entries(spec.input).map(([key, p]) => {
      const base = p.enum ? z.enum(p.enum as [string, ...string[]]) : p.type === 'number' ? z.number() : p.type === 'boolean' ? z.boolean() : z.string()
      const field = base.describe(p.description)
      return [key, p.optional ? field.optional() : field]
    }),
  )
}

type Tools = NonNullable<Parameters<typeof createSdkMcpServer>[0]['tools']>

const AT_HAND = new Set(['create_task', 'ask_user', 'list_plan', 'change_plan', 'remember', 'add_output', 'read_page', 'ausfuehren', LOAD_MORE])
const ready = (t: Tools[number]) => (AT_HAND.has(t.name) ? { ...t, _meta: { ...t._meta, 'anthropic/alwaysLoad': true } } : t)

export function ensembleServer(specs: ToolSpec[], call: (name: string, input: Record<string, unknown>) => Promise<string>, native: Tools) {
  return createSdkMcpServer({
    name: 'ensemble',
    version: '1.0.0',
    tools: [
      ...specs.map((spec) => tool(spec.name, spec.description, shape(spec), async (input) => ({ content: [{ type: 'text' as const, text: await call(spec.name, input) }] }))),
      ...native,
    ].map(ready),
  })
}
