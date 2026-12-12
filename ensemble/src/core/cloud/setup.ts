import type { CloudIds, PermissionLevel, Settings, ToolSpec } from '../types'
import type { BetaManagedAgentsAgentToolset20260401Params } from '@anthropic-ai/sdk/resources/beta/agents/agents'
import type { Client } from './client'
import { systemPrompt } from '../prompts'
import { jsonSchema, TOOL_SPECS } from '../tools'

export const MEMORY_STORE = 'ensemble-gedaechtnis'
export const SYNC_STORE = 'ensemble-sync'
const ENVIRONMENT = 'ensemble'
const AGENT_TAG = { app: 'ensemble' }

type Policy = { type: 'auto' } | { type: 'always_ask' } | { type: 'always_allow' }

const policy = (level: PermissionLevel, risky: boolean): Policy => {
  if (level === 'full') return { type: 'always_allow' }
  if (level === 'ask-always' || (level === 'ask-risky' && risky)) return { type: 'always_ask' }
  return { type: 'auto' }
}

export function toolset(settings: Settings): BetaManagedAgentsAgentToolset20260401Params {
  const risky = policy(settings.permission, true)
  return {
    type: 'agent_toolset_20260401',
    default_config: { enabled: true, permission_policy: policy(settings.permission, false) },
    configs: [
      { name: 'bash', permission_policy: risky },
      { name: 'write', permission_policy: risky },
      { name: 'edit', permission_policy: risky },
      { name: 'web_search', enabled: settings.webTools },
      { name: 'web_fetch', enabled: settings.webTools },
    ],
  }
}

export const CLOUD_TOOLS: ToolSpec[] = TOOL_SPECS.filter((t) => t.name !== 'add_output')

export function customTools() {
  return CLOUD_TOOLS.map((t) => ({ type: 'custom' as const, name: t.name, description: t.description, input_schema: jsonSchema(t), permission_policy: { type: 'auto' as const } }))
}

export function agentConfig(settings: Settings) {
  return {
    name: 'Ensemble',
    model: { id: settings.model, effort: settings.effort },
    system: systemPrompt({ settings, memory: '', now: null, where: 'cloud' }),
    tools: [toolset(settings)],
  }
}

export async function configHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function ensureCloud(client: Client, accountId: string, settings: Settings, existing: CloudIds | null): Promise<CloudIds> {
  const known = existing?.accountId === accountId ? existing : null
  const config = agentConfig(settings)
  const hash = await configHash(config)

  let agentId = known?.agentId
  if (!agentId) {
    for await (const a of client.beta.agents.list({ limit: 100 })) {
      if (a.metadata?.app === AGENT_TAG.app && !a.archived_at) {
        agentId = a.id
        break
      }
    }
  }
  if (!agentId) agentId = (await client.beta.agents.create({ ...config, metadata: { ...AGENT_TAG, config: hash } })).id
  else {
    const agent = await client.beta.agents.retrieve(agentId)
    if (agent.metadata?.config !== hash) await client.beta.agents.update(agentId, { ...config, metadata: { ...AGENT_TAG, config: hash } })
  }

  let environmentId = known?.environmentId
  if (!environmentId) {
    for await (const e of client.beta.environments.list({ limit: 100 })) {
      if (e.name === ENVIRONMENT && !e.archived_at) {
        environmentId = e.id
        break
      }
    }
  }
  environmentId ??= (await client.beta.environments.create({ name: ENVIRONMENT, config: { type: 'cloud', networking: { type: 'unrestricted' } } })).id

  const stores = new Map<string, string>()
  if (!known?.memoryStoreId || !known.syncStoreId) {
    for await (const m of client.beta.memoryStores.list({ limit: 100 })) if (!m.archived_at && !stores.has(m.name)) stores.set(m.name, m.id)
  }
  const store = async (name: string, description: string, current?: string) =>
    current ?? stores.get(name) ?? (await client.beta.memoryStores.create({ name, description, metadata: AGENT_TAG })).id

  return {
    accountId,
    agentId,
    environmentId,
    memoryStoreId: await store(MEMORY_STORE, 'Was Claude über dich weiß, für alle Geräte und Konten von Ensemble.', known?.memoryStoreId),
    syncStoreId: await store(SYNC_STORE, 'Verlauf, Aufgaben und Routinen von Ensemble, zum Abgleich zwischen Geräten.', known?.syncStoreId),
  }
}

export function sessionResources(ids: CloudIds) {
  return [
    {
      type: 'memory_store' as const,
      memory_store_id: ids.memoryStoreId,
      access: 'read_write' as const,
      instructions: 'Gedächtnis über den Menschen: profil.md, vorlieben.md, arbeitsweise.md, notizen.md. Neue dauerhafte Erinnerungen als Stichpunkt mit Datum in die passende Datei.',
    },
    {
      type: 'memory_store' as const,
      memory_store_id: ids.syncStoreId,
      access: 'read_only' as const,
      instructions: 'Zustand der App: tasks/<id>.json (Aufgaben), messages/<kanal>/<datum>.json (Verlauf), routines.json. Nur lesen.',
    },
  ]
}
