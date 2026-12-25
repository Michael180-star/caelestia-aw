import type { BackgroundConfig, BackgroundReport } from '../platform/types'
import { configure } from './runner'

export type Shelf = (change?: Record<string, string | null>) => Promise<Record<string, string>>

export async function handOver(shelf: Shelf, config: BackgroundConfig | null): Promise<BackgroundReport> {
  const held = await shelf()
  const change: Record<string, string | null> = {}
  const set = (key: string, value: string | null) => void (change[key] = value)
  const report = configure({ get: (key) => (key in change ? change[key] : (held[key] ?? null)), set, remove: (key) => set(key, null) }, config)
  await shelf(change)
  return report
}
