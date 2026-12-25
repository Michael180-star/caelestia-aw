import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, dateOf, monthGrid, weekday } from '../../core/plan/days'
import { linkOf, markOf, type Streak } from '../../core/plan/streak'
import { progressOn, type PlanState } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { capital, dayShort, locale } from '../schedule'
import { Ring } from './Ring'
import { dayTitle, markLabel } from './words'

export function Month({ plan, streak, now, onPick }: { plan: PlanState; streak: Streak; now: number; onPick: (day: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const today = dayKey(now)
  const [first, setFirst] = useState(`${today.slice(0, 7)}-01`)
  const days = monthGrid(first)
  const [start, end] = [days.indexOf(first), days.findLastIndex((day) => day.slice(0, 7) === first.slice(0, 7))]
  const go = (n: number) => setFirst(`${addDays(first, n < 0 ? -1 : 31).slice(0, 7)}-01`)
  return (
    <section className="month">
      <header>
        <h2>{capital(new Intl.DateTimeFormat(locale(lang), { month: 'long', year: 'numeric' }).format(dateOf(first)))}</h2>
        <button className="icon-btn" onClick={() => go(-1)} aria-label={t('streak.prevMonth')}>
          <ChevronLeft size={19} />
        </button>
        <button className="icon-btn" onClick={() => go(1)} aria-label={t('streak.nextMonth')}>
          <ChevronRight size={19} />
        </button>
      </header>
      <div className="month__grid">
        {days.slice(0, 7).map((day) => (
          <span key={day} className="month__name">
            {dayShort(weekday(day), lang)}
          </span>
        ))}
        {days.map((day, i) => {
          if (i < start || i > end) return <span key={day} />
          const [mark, progress, { before, after }, { title, date }] = [markOf(plan, streak, day, now), progressOn(plan, day), linkOf(streak, day), dayTitle(day, today, t, lang)]
          const label = [title, date, markLabel(mark, progress, t)].filter(Boolean).join(', ')
          return (
            <button
              key={day}
              className={`month__day${before ? ' has-before' : ''}${after ? ' has-after' : ''}${i === start || i % 7 === 0 ? ' is-first' : ''}${i === end || i % 7 === 6 ? ' is-last' : ''}${day === today ? ' is-today' : ''}${day > today ? ' is-ahead' : ''}`}
              onClick={() => onPick(day)}
              aria-label={label}
              title={label}
            >
              <Ring mark={mark} progress={progress}>
                {Number(day.slice(8))}
              </Ring>
            </button>
          )
        })}
      </div>
    </section>
  )
}
