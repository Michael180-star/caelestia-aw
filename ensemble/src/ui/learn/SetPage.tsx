import { useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronDown, Flag, Trash2 } from 'lucide-react'
import { createTask } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { patchSet, removeSet } from '../../core/learn/actions'
import { repairGoal } from '../../core/learn/build'
import { covers, examOf, goalOf, levelOf } from '../../core/learn/progress'
import type { Exercise, StudySet } from '../../core/learn/types'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Markdown } from '../chat/Markdown'
import { Row, Section, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { useLearn, useNow } from '../hooks'
import { Rich } from '../math/Rich'
import { ui } from '../state'
import { Builds } from './Builds'
import { buildsOf, solid, type Solid } from './overview'
import { Ready } from './Ready'
import { TaskSheet } from './TaskSheet'
import { examDay, lineOf } from './words'

function byTopic(tasks: Exercise[]): [string, Exercise[]][] {
  const all = new Map<string, Exercise[]>()
  for (const x of tasks) all.set(x.topic, [...(all.get(x.topic) ?? []), x])
  return [...all]
}

const STATES: Solid[] = ['sits', 'coming', 'weak', 'new']

export function SetPage({ id }: { id: string }) {
  const t = useT()
  const app = useApp()
  const s = useLearn()
  const now = useNow()
  const lang = useEnsemble((st) => st.settings.language)
  const tasks = useEnsemble((st) => st.tasks)
  const [open, setOpen] = useState<string | null>(null)
  const set = s.sets[id]
  const subject = s.subjects[set.subject]
  const goal = goalOf(s, [set], now)
  const exam = subject ? examOf(s, subject, now) : null
  const reported = Object.keys(set.reported ?? {}).filter((x) => set.tasks.some((task) => task.id === x))
  const topics = useMemo(() => byTopic(set.tasks), [set.tasks])
  const builds = buildsOf(tasks, now).filter((x) => x.goal.includes(id))
  const shown = open ? set.tasks.find((x) => x.id === open) : undefined
  const repair = () => {
    const task = createTask({ title: t('learn.repairTitle', { title: set.title }), goal: repairGoal({ id, title: set.title, reported: Object.fromEntries(reported.map((x) => [x, set.reported![x]])) }), threadId: MAIN_THREAD, learn: subject?.name ?? '' })
    app.runner.startTask(task.id)
  }
  const remove = async () => {
    if (!(await ui.confirm(t('learn.removeSetAsk', { title: set.title }), t('common.delete')))) return
    ui.set({ learn: { type: 'subject', id: set.subject } })
    removeSet(id)
  }
  return (
    <Page
      title={set.title}
      onBack={() => ui.set({ learn: subject ? { type: 'subject', id: subject.id } : null })}
      action={
        <button className="round round--small" onClick={() => void remove()} aria-label={t('common.delete')}>
          <Trash2 size={17} />
        </button>
      }
    >
      {set.tasks.length > 0 && <Ready level={levelOf(s, [set], now, goal)} exam={goal} sets={[id]} now={now} />}
      <Builds tasks={builds} />
      {exam && (
        <Section>
          <Row label={t('learn.asked', { day: examDay(exam, dayKey(now), t, lang) })} hint={[exam.title, exam.note].filter(Boolean).join(': ')}>
            <Toggle on={covers(s, set, exam)} label={exam.title} onChange={(on) => patchSet(id, { exam: { day: exam.day, on } })} />
          </Row>
        </Section>
      )}
      {reported.length > 0 && !builds.length && (
        <div className="learn-open">
          <p>
            <Flag size={16} /> {t(reported.length === 1 ? 'learn.reportedOne' : 'learn.reportedMany', { n: reported.length })}
          </p>
          <button className="btn btn--ghost btn--small" onClick={repair}>
            {t('learn.repair')}
          </button>
        </div>
      )}
      {set.sheet && (
        <details className="card cheat">
          <summary>
            {t('learn.sheet')} <ChevronDown size={18} />
          </summary>
          <Markdown text={set.sheet} sure />
        </details>
      )}
      <section className="form-section">
        <h2>{t('learn.questions')}</h2>
        <div className="card">
          {topics.map(([topic, list]) => (
            <TopicFold key={topic} topic={topic} list={list} set={set} now={now} onOpen={setOpen} />
          ))}
          <button className="row-item row-item--action row-item--add" onClick={() => ui.openTopic({ subject: subject?.name, topic: set.title })}>
            {t('learn.grow')}
          </button>
        </div>
        <ul className="legend">
          {STATES.map((state) => (
            <li key={state}>
              <span className={`dot dot--${state}`} /> {t(`learn.state.${state}`)}
            </li>
          ))}
        </ul>
        {set.sources.length > 0 && <p className="form-note">{t('learn.from', { source: set.sources.join(', ') })}</p>}
      </section>
      <AnimatePresence>{shown && <TaskSheet key={shown.id} set={set} task={shown} onClose={() => setOpen(null)} />}</AnimatePresence>
    </Page>
  )
}

function TopicFold({ topic, list, set, now, onOpen }: { topic: string; list: Exercise[]; set: StudySet; now: number; onOpen: (id: string) => void }) {
  const t = useT()
  const reviews = useEnsemble((s) => s.reviews[set.id])
  const states = list.map((x) => solid(reviews?.[x.id], now))
  const count = STATES.flatMap((state) => {
    const n = states.filter((x) => x === state).length
    return n ? [`${n} ${t(`learn.state.${state}`)}`] : []
  }).join(', ')
  return (
    <details className="fold">
      <summary className="row-item">
        <span className="row-item__text">
          <span className="row-item__label">{topic}</span>
          <span className="dots" role="img" aria-label={count}>
            {states.map((state, i) => (
              <span key={i} className={`dot dot--${state}`} />
            ))}
          </span>
        </span>
        <ChevronDown size={18} className="row-item__icon" />
      </summary>
      <ul>
        {list.map((x, i) => (
          <li key={x.id}>
            <button onClick={() => onOpen(x.id)}>
              <span className={`dot dot--${states[i]}`} />
              <span>
                <Rich text={lineOf(x.ask || (x.kind === 'balance' ? `$\\ce{${x.equation}}$` : ''))} />
              </span>
              {set.reported?.[x.id] !== undefined && <Flag size={14} />}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
