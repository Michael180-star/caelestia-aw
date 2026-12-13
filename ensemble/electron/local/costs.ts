import { app } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson } from '../json'

type Costs = Record<string, { usd: number; at: number }>

const KEEP_MS = 45 * 86_400_000
const file = () => join(app.getPath('userData'), 'session-costs.json')

let costs: Promise<Costs> | null = null
let queue = Promise.resolve()

const load = () => (costs ??= readJson<Costs>(file()).then((c) => c ?? {}))

export async function spentIn(sessionId: string | undefined): Promise<number> {
  return sessionId ? ((await load())[sessionId]?.usd ?? 0) : 0
}

export function recordSpend(sessionId: string, usd: number): void {
  queue = queue
    .then(async () => {
      const all = await load()
      const now = Date.now()
      all[sessionId] = { usd, at: now }
      for (const [id, c] of Object.entries(all)) if (now - c.at > KEEP_MS) delete all[id]
      await writeJson(file(), all)
    })
    .catch(() => undefined)
}
