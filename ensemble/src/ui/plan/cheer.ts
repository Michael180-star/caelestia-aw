import { patchSettings } from '../../core/actions'
import { tickPlan } from '../../core/plan/actions'
import { streakOf } from '../../core/plan/streak'
import { store } from '../../core/store'
import { dayKey } from '../../core/time'

export interface Cheer {
  days: number
  milestone: number | null
  late: boolean
}

export function cheerFor(change: () => void): Cheer | null {
  const now = Date.now()
  const today = dayKey(now)
  const before = streakOf(store.get(), now)
  change()
  const after = streakOf(store.get(), now)
  const late = before.pending !== null && after.current > before.current && after.today === before.today
  const fresh = before.today !== 'kept' && after.today === 'kept' && store.get().settings.cheered !== today
  if (!(late || fresh)) return null
  const milestone = after.reached > before.reached ? after.reached : null
  patchSettings({ ...(fresh ? { cheered: today } : {}), ...(milestone ? { outfit: null } : {}) })
  return { days: after.current, milestone, late }
}

export function tick(id: string, done: boolean): Cheer | null {
  const cheer = done ? cheerFor(() => tickPlan(id, true)) : null
  if (!done) tickPlan(id, false)
  return cheer
}
