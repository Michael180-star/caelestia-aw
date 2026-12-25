import { useEffect, useState } from 'react'
import { cloudReady } from '../core/accounts'
import { streakOf, type Streak } from '../core/plan/streak'
import type { PlanState } from '../core/plan/view'
import { useEnsemble, type State } from '../core/store'
import { outfitOf } from './mascot/outfits'

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setOn(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return on
}

let latest: PlanState = { plan: {}, series: {}, feeds: {}, streak: {} }
let known: { plan: PlanState; minute: number; streak: Streak } | null = null

function planOf({ plan, series, feeds, streak }: State): PlanState {
  if (latest.plan !== plan || latest.series !== series || latest.feeds !== feeds || latest.streak !== streak) latest = { plan, series, feeds, streak }
  return latest
}

function streakAt(plan: PlanState, now: number): Streak {
  const minute = Math.floor(now / 60_000)
  if (known?.plan !== plan || known.minute !== minute) known = { plan, minute, streak: streakOf(plan, now) }
  return known.streak
}

export const usePlan = (): PlanState => useEnsemble(planOf)

export const useStreak = (now: number): Streak => streakAt(usePlan(), now)

export function useOutfit(): number {
  const picked = useEnsemble((s) => s.settings.outfit)
  const reached = useEnsemble((s) => streakAt(planOf(s), Date.now()).reached)
  return outfitOf(reached, picked)
}

export function useCloudCount(): { ready: number; total: number } {
  const ready = useEnsemble((s) => s.accounts.filter((a) => cloudReady(a, s.secrets) && !s.usage[a.id]?.cloudError).length)
  const total = useEnsemble((s) => s.accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt).length)
  return { ready, total }
}
