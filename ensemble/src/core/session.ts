import { serves } from './cloud/gear'
import type { Gear } from './cloud/protocol'

export interface SessionMark {
  at: number
  size: number
  gear: Gear
  account: string
  system: string
}

const WARM_MS = 4.5 * 60_000

export const isWarm = (mark: SessionMark, now: number, account: string) => now - mark.at < WARM_MS && mark.account === account

export function keepSession(mark: SessionMark | undefined, next: { now: number; account: string; gear: Gear; system: string; small: number }): boolean {
  if (!mark || mark.system !== next.system) return false
  return mark.size <= next.small || (isWarm(mark, next.now, next.account) && serves(mark.gear, next.gear))
}
