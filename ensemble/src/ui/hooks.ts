import { useEffect, useState } from 'react'
import { cloudCount } from '../core/accounts'
import type { LearnState } from '../core/learn/progress'
import { streakOf, type Streak } from '../core/plan/streak'
import type { PlanState } from '../core/plan/view'
import { useEnsemble, type State } from '../core/store'
import type { AccountKind } from '../core/types'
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

let learning: LearnState = { ...latest, subjects: {}, sets: {}, reviews: {} }

function learnOf(s: State): LearnState {
  const plan = planOf(s)
  const { subjects, sets, reviews } = s
  if (learning.plan !== plan.plan || learning.series !== plan.series || learning.feeds !== plan.feeds || learning.streak !== plan.streak || learning.subjects !== subjects || learning.sets !== sets || learning.reviews !== reviews) learning = { ...plan, subjects, sets, reviews }
  return learning
}

export const useLearn = (): LearnState => useEnsemble(learnOf)

export const useStreak = (now: number): Streak => streakAt(usePlan(), now)

export function useOutfit(): number {
  const picked = useEnsemble((s) => s.settings.outfit)
  const reached = useEnsemble((s) => streakAt(planOf(s), Date.now()).reached)
  return outfitOf(reached, picked)
}

export function useCloudCount(kind?: AccountKind): { ready: number; total: number } {
  const ready = useEnsemble((s) => cloudCount(s, kind).ready)
  const total = useEnsemble((s) => cloudCount(s, kind).total)
  return { ready, total }
}
