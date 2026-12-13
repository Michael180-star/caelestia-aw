import Anthropic from '@anthropic-ai/sdk'
import type { CloudIds, Routine, Settings } from '../types'
import { NO_RETRY, type Client } from './client'
import { configHash, sessionResources } from './setup'
import { toCron } from '../schedule'
import { briefPrompt, checkinPrompt } from '../prompts'
import { mapCloudEvent, newMapState, type CloudEvent } from './events'
import { claimPath } from '../sync/host'

const cents = (usd: number) => String(Math.max(1, Math.round(usd * 100)))

export function routinePrompt(r: Routine, settings: Settings): string {
  if (r.builtin === 'brief') return briefPrompt(settings.name)
  if (r.builtin === 'checkin') return checkinPrompt()
  return r.prompt
}

export async function deploymentSpec(r: Routine, ids: CloudIds, settings: Settings) {
  const spec = {
    name: `Ensemble · ${r.title}`.slice(0, 120),
    agent: ids.agentId,
    environment_id: ids.environmentId,
    initial_events: [{ type: 'user.message' as const, content: [{ type: 'text' as const, text: routinePrompt(r, settings) }] }],
    schedule: { type: 'cron' as const, expression: toCron(r.schedule), timezone: settings.timezone },
    resources: sessionResources(ids),
    budget: { type: 'limit' as const, max_list_cost: { amount: cents(settings.routineBudgetUsd), currency: 'USD' as const } },
    async_tools: { type: 'enabled' as const },
    metadata: { app: 'ensemble', routine: r.id },
  }
  return { spec, hash: await configHash({ spec, enabled: r.enabled && !settings.pauseAll, deleted: !!r.deletedAt }) }
}

export interface DeploymentChange {
  routineId: string
  deploymentId?: string
  deployed: string
}

export async function syncDeployment(client: Client, ids: CloudIds, r: Routine, settings: Settings): Promise<DeploymentChange | null> {
  const { spec, hash } = await deploymentSpec(r, ids, settings)
  if (r.deployed === hash) return null
  let id = r.deploymentId
  if (!id) {
    for await (const d of client.beta.deployments.list({ limit: 100 })) {
      if (d.metadata?.routine === r.id && !d.archived_at) {
        id = d.id
        break
      }
    }
  }
  if (r.deletedAt) {
    if (id) await client.beta.deployments.archive(id).catch(ignoreMissing)
    return { routineId: r.id, deploymentId: undefined, deployed: hash }
  }
  if (id && !(await client.beta.deployments.update(id, spec).then(() => true, ignoreMissing))) id = undefined
  if (!id) id = (await client.beta.deployments.create(spec)).id
  const active = r.enabled && !settings.pauseAll
  const current = await client.beta.deployments.retrieve(id)
  if (active && current.status === 'paused') await client.beta.deployments.unpause(id)
  if (!active && current.status === 'active') await client.beta.deployments.pause(id)
  return { routineId: r.id, deploymentId: id, deployed: hash }
}

function ignoreMissing(e: unknown): false {
  if (e instanceof Anthropic.APIError && e.status === 404) return false
  throw e
}

export interface FinishedRun {
  runId: string
  routineId: string
  sessionId: string | null
  createdAt: number
  text: string
  error: string | null
  costUsd: number
}

const HANGING_MS = 6 * 3_600_000

export async function finishedRuns(client: Client, routines: Routine[], since: number, now = Date.now()): Promise<{ runs: FinishedRun[]; oldestPending: number | null }> {
  const byDeployment = new Map(routines.filter((r) => r.deploymentId).map((r) => [r.deploymentId!, r]))
  const runs: FinishedRun[] = []
  let oldestPending: number | null = null
  for await (const run of client.beta.deploymentRuns.list({ 'created_at[gt]': new Date(since).toISOString(), limit: 100 })) {
    const routine = byDeployment.get(run.deployment_id)
    if (!routine) continue
    const createdAt = Date.parse(run.created_at)
    if (run.error || !run.session_id) {
      runs.push({ runId: run.id, routineId: routine.id, sessionId: null, createdAt, text: '', error: run.error?.type ?? 'Lauf nicht gestartet', costUsd: 0 })
      continue
    }
    const session = await client.beta.sessions.retrieve(run.session_id)
    if (session.status === 'running' || session.status === 'rescheduling') {
      if (now - createdAt < HANGING_MS) oldestPending = Math.min(oldestPending ?? createdAt, createdAt)
      continue
    }
    const state = newMapState()
    for await (const e of client.beta.sessions.events.list(run.session_id, { order: 'asc', limit: 200 })) mapCloudEvent(e as unknown as CloudEvent, state, now)
    const costUsd = Number(session.usage?.list_cost?.amount ?? 0) / 100
    runs.push({ runId: run.id, routineId: routine.id, sessionId: run.session_id, createdAt, text: state.text.join('\n\n'), error: null, costUsd })
  }
  return { runs: runs.sort((a, b) => a.createdAt - b.createdAt), oldestPending }
}

export async function claim(client: Client, syncStoreId: string, run: { runId: string; createdAt: number }): Promise<boolean> {
  try {
    await client.beta.memoryStores.memories.create(syncStoreId, { path: claimPath(run.runId, run.createdAt), content: JSON.stringify({ at: Date.now() }) }, NO_RETRY)
    return true
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status === 409) return false
    throw e
  }
}
