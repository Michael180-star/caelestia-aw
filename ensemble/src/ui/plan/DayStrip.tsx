import { useMemo } from 'react'
import { weekday, weekOf } from '../../core/plan/days'
import { markOf, type Streak } from '../../core/plan/streak'
import { examsBetween, progressOn, type PlanState } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { dayShort } from '../schedule'
import { Ring } from './Ring'
import { dayTitle, markLabel } from './words'

export function DayStrip({ plan, streak, day, now, onPick }: { plan: PlanState; streak: Streak; day: string; now: number; onPick: (day: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const today = dayKey(now)
  const days = weekOf(day)
  const tests = useMemo(() => new Set(examsBetween(plan, days[0], days[6]).map((e) => e.day)), [plan, days[0]])
  return (
    <div className="day-strip">
      {days.map((d) => {
        const [mark, progress, { title, date }] = [markOf(plan, streak, d, now), progressOn(plan, d), dayTitle(d, today, t, lang)]
        const label = [title, date, tests.has(d) && t('plan.test'), markLabel(mark, progress, t)].filter(Boolean).join(', ')
        return (
          <button key={d} className={`day-strip__day${d === day ? ' is-on' : ''}${d === today ? ' is-today' : ''}`} onClick={() => onPick(d)} aria-label={label} title={label} aria-current={d === day ? 'date' : undefined}>
            <span className="day-strip__name">{dayShort(weekday(d), lang)}</span>
            <Ring mark={mark} progress={progress}>
              {Number(d.slice(8))}
            </Ring>
            <span className={`day-strip__dot${tests.has(d) ? ' is-test' : mark === 'planned' ? ' is-planned' : ''}`} />
          </button>
        )
      })}
    </div>
  )
}
