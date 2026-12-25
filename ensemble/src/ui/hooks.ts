import { useEffect, useMemo, useState } from 'react'
import { cloudReady } from '../core/accounts'
import type { PlanState } from '../core/plan/view'
import { useEnsemble } from '../core/store'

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

export function usePlan(): PlanState {
  const plan = useEnsemble((s) => s.plan)
  const series = useEnsemble((s) => s.series)
  const feeds = useEnsemble((s) => s.feeds)
  const streak = useEnsemble((s) => s.streak)
  return useMemo(() => ({ plan, series, feeds, streak }), [plan, series, feeds, streak])
}

export function useCloudCount(): { ready: number; total: number } {
  const ready = useEnsemble((s) => s.accounts.filter((a) => cloudReady(a, s.secrets) && !s.usage[a.id]?.cloudError).length)
  const total = useEnsemble((s) => s.accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt).length)
  return { ready, total }
}
