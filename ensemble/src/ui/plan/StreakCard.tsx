import type { CSSProperties } from 'react'
import { ChevronRight } from 'lucide-react'
import { weekday, weekOf } from '../../core/plan/days'
import { linkOf, markOf, type Streak } from '../../core/plan/streak'
import { progressOn, type PlanState } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { useNow, usePlan, useStreak } from '../hooks'
import { Mascot } from '../mascot/Mascot'
import type { Activity } from '../mascot/sprites'
import { dayShort } from '../schedule'
import { ui, useUi } from '../state'
import { streakWords } from './words'

export const figureOf = ({ today, pending }: Streak): Activity => (pending ? 'wave' : today === 'kept' ? 'cheer' : today === 'open' ? 'type' : 'coffee')

function useStreakNow() {
  const t = useT()
  const now = useNow()
  const plan = usePlan()
  const streak = useStreak(now)
  const progress = progressOn(plan, dayKey(now))
  return { now, plan, streak, progress, ...streakWords(streak, progress, t) }
}

export function StreakCard() {
  const { now, plan, streak, progress, title, line } = useStreakNow()
  const on = useUi((s) => s.screen === 'streak')
  return (
    <button className={`streak-card${on ? ' is-active' : ''}${streak.pending ? ' is-urgent' : ''}`} onClick={() => ui.set({ screen: 'streak', back: null, menu: false })}>
      <span className="streak-card__top">
        <span>
          <strong>{title}</strong>
          <small>{line}</small>
        </span>
        <Mascot activity={figureOf(streak)} animate={false} size={36} />
      </span>
      <Chain plan={plan} streak={streak} now={now} progress={progress} />
    </button>
  )
}

export function StreakRow() {
  const { streak, title, line } = useStreakNow()
  return (
    <button className={`streak-row${streak.pending ? ' is-urgent' : ''}`} onClick={() => ui.set({ screen: 'streak', back: 'day' })}>
      <Mascot activity={figureOf(streak)} animate={false} size={26} />
      <span>
        <strong>{title}</strong>
        <small>{line}</small>
      </span>
      <ChevronRight size={17} />
    </button>
  )
}

export function Chain({ plan, streak, now, progress }: { plan: PlanState; streak: Streak; now: number; progress: { done: number; total: number } }) {
  const lang = useEnsemble((s) => s.settings.language)
  const today = dayKey(now)
  return (
    <span className="chain" aria-hidden>
      {weekOf(today).map((day) => {
        const { before, after } = linkOf(streak, day)
        const mark = markOf(plan, streak, day, now) ?? 'none'
        const part = day === today && progress.total ? progress.done / progress.total : 0
        return (
          <span key={day} className={`chain__day${before ? ' has-before' : ''}${after ? ' has-after' : ''}${day === today ? ' is-today' : ''}`}>
            <i className={`chain__dot is-${mark}`} style={{ '--part': part } as CSSProperties} />
            {dayShort(weekday(day), lang)}
          </span>
        )
      })}
    </span>
  )
}
