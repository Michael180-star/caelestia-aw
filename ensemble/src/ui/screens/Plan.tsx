import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronLeft, ChevronRight, PencilLine } from 'lucide-react'
import { addDays, weekOf } from '../../core/plan/days'
import { streakOf, type Streak } from '../../core/plan/streak'
import { examsBetween, findIn, holidayOn, inbox, overdue, rowsOn, type PlanState } from '../../core/plan/view'
import { FRESH_MS } from '../../core/school/feeds'
import { store, useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Segmented } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { useNow, usePlan } from '../hooks'
import { DayList } from '../plan/DayList'
import { DayStrip } from '../plan/DayStrip'
import { Entry } from '../plan/Entry'
import { ItemSheet } from '../plan/ItemSheet'
import { Overdue } from '../plan/Overdue'
import { dayTitle, examLine, weekTitle } from '../plan/words'
import { ui, useUi } from '../state'

const AHEAD = 14

export function Plan({ view }: { view: 'day' | 'week' }) {
  const t = useT()
  const app = useApp()
  const lang = useEnsemble((s) => s.settings.language)
  const now = useNow()
  const plan = usePlan()
  const today = dayKey(now)
  const day = useUi((s) => s.planDay) ?? today
  const [target, setTarget] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const streak = useMemo(() => streakOf(plan, now), [plan, now])
  const week = view === 'week'
  const range = week ? weekOf(day) : [day]
  const away = !range.includes(today)
  const { title, date } = week ? weekTitle(day, today, t, lang) : dayTitle(day, today, t, lang)
  const item = editing ? findIn(plan, editing) : null

  useEffect(() => void app.feeds.refresh(FRESH_MS), [app])
  useEffect(() => () => {
    const job = store.get().jobs[ui.get().planJob ?? '']
    if (!job || job.state === 'done' || job.state === 'failed') ui.set({ planJob: null })
  }, [])

  const show = (next: string) => {
    setTarget(null)
    ui.set({ planDay: next === today ? null : next })
  }
  const go = (n: number) => {
    const next = week ? weekOf(addDays(day, 7 * n)) : [addDays(day, n)]
    show(next.includes(today) ? today : next[0])
  }

  return (
    <Page
      title={
        <Segmented
          value={view}
          onChange={(screen) => ui.set({ screen })}
          options={[
            { value: 'day', label: t('screen.day') },
            { value: 'week', label: t('screen.week') },
          ]}
        />
      }
      onBack={() => ui.set({ screen: null })}
      dock={range[range.length - 1] >= today && <Entry view={view} day={day} target={week ? target : day} now={now} onClearTarget={week ? () => setTarget(null) : undefined} />}
    >
      <div className="plan-head">
        <div className="plan-head__title">
          <h1>{title}</h1>
          <p>{[date, !week && holidayOn(plan, day)].filter(Boolean).join(', ')}</p>
        </div>
        {away && (
          <button className="btn btn--ghost btn--small" onClick={() => show(today)}>
            {t('time.today')}
          </button>
        )}
        <button className="round round--small" onClick={() => go(-1)} aria-label={t(week ? 'plan.prevWeek' : 'plan.prevDay')}>
          <ChevronLeft size={19} />
        </button>
        <button className="round round--small" onClick={() => go(1)} aria-label={t(week ? 'plan.nextWeek' : 'plan.nextDay')}>
          <ChevronRight size={19} />
        </button>
      </div>
      {!week && <Day plan={plan} streak={streak} day={day} now={now} onPick={show} onOpen={setEditing} />}
      <AnimatePresence>{item && <ItemSheet key={item.id} item={item} today={today} onClose={() => setEditing(null)} />}</AnimatePresence>
    </Page>
  )
}

function Day({ plan, streak, day, now, onPick, onOpen }: { plan: PlanState; streak: Streak; day: string; now: number; onPick: (day: string) => void; onOpen: (id: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const today = dayKey(now)
  const rows = rowsOn(plan, day)
  const late = day === today ? overdue(plan, now) : []
  const tests = day === today ? examsBetween(plan, addDays(today, 1), addDays(today, AHEAD)).slice(0, 2) : []
  const waiting = day < today ? 0 : inbox(plan).length
  return (
    <>
      <DayStrip plan={plan} streak={streak} day={day} now={now} onPick={onPick} />
      {tests.length > 0 && (
        <div className="plan-tests">
          {tests.map((exam) => (
            <button key={exam.id} onClick={() => onPick(exam.day)}>
              <PencilLine size={15} strokeWidth={1.8} /> {examLine(exam, today, lang)}
            </button>
          ))}
        </div>
      )}
      {late.length > 0 && <Overdue items={late} today={today} onOpen={onOpen} />}
      {rows.length > 0 ? (
        <DayList key={day} rows={rows} today={today} onOpen={onOpen} />
      ) : (
        <div className="plan-empty">
          <p>{t(day < today ? 'plan.emptyPast' : day === today ? 'plan.emptyToday' : 'plan.emptyDay')}</p>
          {day >= today && <p>{t('plan.emptyHint')}</p>}
        </div>
      )}
      {waiting > 0 && (
        <button className="link-btn plan-waiting" onClick={() => ui.set({ screen: 'week' })}>
          {t('plan.inboxCount', { n: waiting })}
        </button>
      )}
    </>
  )
}
