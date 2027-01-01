import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { PC_TOOLS } from '../../src/core/toolSpecs'
import { nativeTools } from './native'
import { ensembleServer } from './tools'

async function offered() {
  const calls: unknown[] = []
  const native = nativeTools({ screen: true, handOver: async () => true, reload: async () => '', page: async () => '', execute: async () => '' })
  const server = ensembleServer(PC_TOOLS, async (name, input) => (calls.push([name, input]), 'gut'), native)
  const [here, there] = InMemoryTransport.createLinkedPair()
  await server.instance.connect(there as never)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(here)
  return { client, calls, tools: (await client.listTools()).tools }
}

describe('the tools of Ensemble on the PC', () => {
  it('has what nearly every talk needs at hand and the rest on demand', async () => {
    const { tools } = await offered()
    const atHand = tools.filter((t) => t._meta?.['anthropic/alwaysLoad']).map((t) => t.name).sort()
    expect(atHand).toEqual(['add_output', 'ask_user', 'ausfuehren', 'change_plan', 'create_task', 'list_plan', 'read_page', 'remember'])
    expect(tools).toHaveLength(PC_TOOLS.length + 5)
  })

  it('passes a call on', async () => {
    const { client, calls } = await offered()
    expect(await client.callTool({ name: 'remember', arguments: { fact: 'mag Tee', topic: 'vorlieben' } })).toMatchObject({ content: [{ type: 'text', text: 'gut' }] })
    expect(calls).toEqual([['remember', { fact: 'mag Tee', topic: 'vorlieben' }]])
  })
})
