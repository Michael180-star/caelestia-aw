import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { AlertCircle, ChevronLeft, ChevronRight, PencilLine, Settings2, X } from 'lucide-react'
import { patchSettings } from '../../core/actions'
import { addDays, weekOf } from '../../core/plan/days'
import { examsBetween, findIn, holidayOn, inbox, overdue, rowsOn, type Exam, type PlanState } from '../../core/plan/view'
import { FRESH_MS } from '../../core/school/feeds'
import { store, useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import type { FeedId } from '../../core/types'
import { useT } from '../../i18n'
import { Segmented } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { useMedia, useNow, usePlan, useStreak } from '../hooks'
import { useReady } from '../learn/inPlan'
import { DayList } from '../plan/DayList'
import { DayStrip } from '../plan/DayStrip'
import { Entry } from '../plan/Entry'
import { needsYou, problemText } from '../plan/feeds'
import { FoldedInbox, Inbox } from '../plan/Inbox'
import { ItemSheet } from '../plan/ItemSheet'
import { Overdue } from '../plan/Overdue'
import { PlanSettings } from '../plan/PlanSettings'
import { SourceSetup } from '../plan/SourceSetup'
import { StreakRow } from '../plan/StreakCard'
import { Week } from '../plan/Week'
import { dayTitle, examLine, weekTitle } from '../plan/words'
import { ui, useUi } from '../state'

const AHEAD = 14
const HINT = 'untis'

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
  const [sheet, setSheet] = useState<'settings' | FeedId | null>(null)
  const wide = useMedia('(min-width: 1240px)')
  const sidebar = useMedia('(min-width: 900px)')
  const streak = useStreak(now)
  const week = view === 'week'
  const range = week ? weekOf(day) : [day]
  const away = !range.includes(today)
  const { title, date } = week ? weekTitle(day, today, t, lang) : dayTitle(day, today, t, lang)
  const item = editing ? findIn(plan, editing) : null
  const holiday = range.map((d) => holidayOn(plan, d)).find(Boolean)
  const late = range.includes(today) ? overdue(plan, now) : []
  const waiting = inbox(plan)

  useEffect(() => void app.feeds.refresh(FRESH_MS), [app])
  useEffect(() => () => {
    const job = store.get().jobs[ui.get().planJob ?? '']
    if (!job || job.state === 'done' || job.state === 'failed') ui.set({ planJob: null })
  }, [])

  const show = (next: string) => {
    setTarget(null)
    ui.set({ planDay: next === today ? null : next })
  }
  const openDay = (next: string) => ui.set({ screen: 'day', planDay: next === today ? null : next })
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
      action={
        <button className="round round--small" onClick={() => setSheet('settings')} aria-label={t('plan.settings')} title={t('plan.settings')}>
          <Settings2 size={18} />
        </button>
      }
      roomy={week && wide}
      dock={range[range.length - 1] >= today && <Entry view={view} day={day} target={week ? target : day} now={now} onClearTarget={week ? () => setTarget(null) : undefined} />}
    >
      <div className="plan-head">
        <div className="plan-head__title">
          <h1>{title}</h1>
          <p>{[date, holiday].filter(Boolean).join(', ')}</p>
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
      <SourceProblems onOpen={setSheet} />
      {week ? (
        <>
          <Tests plan={plan} from={addDays(range[6], 1)} to={addDays(today, AHEAD)} today={today} onPick={openDay} />
          {!wide && late.length > 0 && <Overdue items={late} today={today} onOpen={setEditing} />}
          <Week plan={plan} streak={streak} days={range} now={now} wide={wide} target={target} onAdd={(d) => setTarget((now) => (now === d ? null : d))} onShow={openDay} onOpen={setEditing} />
          <Inbox items={waiting} day={today} today={today} onOpen={setEditing} />
        </>
      ) : (
        <>
          <DayStrip plan={plan} streak={streak} day={day} now={now} onPick={show} />
          {day === today && !sidebar && <StreakRow />}
          {day === today && <Tests plan={plan} from={addDays(today, 1)} to={addDays(today, AHEAD)} today={today} onPick={show} />}
          {late.length > 0 && <Overdue items={late} today={today} onOpen={setEditing} />}
          <Day plan={plan} day={day} today={today} onOpen={setEditing} />
          {day >= today && waiting.length > 0 && <FoldedInbox items={waiting} day={day} today={today} onOpen={setEditing} />}
          {day >= today && <ConnectHint onOpen={() => setSheet('untis')} />}
        </>
      )}
      <AnimatePresence>
        {item && <ItemSheet key={item.id} item={item} today={today} onClose={() => setEditing(null)} />}
        {sheet === 'settings' && <PlanSettings key="settings" onOpen={setSheet} onClose={() => setSheet(null)} />}
        {(sheet === 'untis' || sheet === 'calendar') && <SourceSetup key={sheet} id={sheet} onClose={() => setSheet(null)} />}
      </AnimatePresence>
    </Page>
  )
}

function Day({ plan, day, today, onOpen }: { plan: PlanState; day: string; today: string; onOpen: (id: string) => void }) {
  const t = useT()
  const rows = rowsOn(plan, day)
  if (rows.length) return <DayList key={day} rows={rows} today={today} onOpen={onOpen} />
  return (
    <div className="plan-empty">
      <p>{t(day < today ? 'plan.emptyPast' : day === today ? 'plan.emptyToday' : 'plan.emptyDay')}</p>
      {day >= today && <p>{t('plan.emptyHint')}</p>}
    </div>
  )
}

function Tests({ plan, from, to, today, onPick }: { plan: PlanState; from: string; to: string; today: string; onPick: (day: string) => void }) {
  const exams = to < from ? [] : examsBetween(plan, from, to).filter((e) => e.day > today).slice(0, 2)
  if (!exams.length) return null
  return (
    <div className="plan-tests">
      {exams.map((exam) => (
        <Test key={exam.id} exam={exam} today={today} onPick={onPick} />
      ))}
    </div>
  )
}

function Test({ exam, today, onPick }: { exam: Exam; today: string; onPick: (day: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const known = useReady(exam)
  return (
    <button onClick={() => onPick(exam.day)}>
      <PencilLine size={15} strokeWidth={1.8} /> {[examLine(exam, today, lang), known && t('plan.readyFor', { share: `${Math.round(known.ready * 100)} %` })].filter(Boolean).join(', ')}
    </button>
  )
}

function SourceProblems({ onOpen }: { onOpen: (id: FeedId) => void }) {
  const t = useT()
  const feeds = useEnsemble((s) => s.feeds)
  const status = useEnsemble((s) => s.feedStatus)
  return (['untis', 'calendar'] as const).map((id) => {
    const problem = status[id]
    if (!problem || problem === 'loading' || !needsYou(problem)) return null
    return (
      <div key={id} className="notice notice--error plan-notice">
        <AlertCircle size={16} />
        <span>{problemText(problem, feeds[id]?.name || (id === 'untis' ? 'WebUntis' : t('plan.calendar')), t)}</span>
        <button className="notice__action" onClick={() => onOpen(id)}>
          {t('feed.change')}
        </button>
      </div>
    )
  })
}

function ConnectHint({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const app = useApp()
  const connected = useEnsemble((s) => !!s.secrets.untis || (!!s.feeds.untis && !s.feeds.untis.off))
  const dismissed = useEnsemble((s) => s.settings.dismissed)
  if (connected || !app.platform.untis || dismissed.includes(HINT)) return null
  return (
    <div className="notice plan-notice">
      <span>{t('plan.connectHint')}</span>
      <button className="notice__action" onClick={onOpen}>
        {t('plan.connect')}
      </button>
      <button className="icon-btn" onClick={() => patchSettings({ dismissed: [...dismissed, HINT] })} aria-label={t('common.close')}>
        <X size={16} />
      </button>
    </div>
  )
}
