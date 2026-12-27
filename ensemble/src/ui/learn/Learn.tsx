import { useEffect } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { saveSet } from '../../core/learn/actions'
import { readSet } from '../../core/learn/format'
import example from '../../core/learn/examples/saeuren-und-basen.md?raw'
import { nextStep, uncovered, type Step } from '../../core/learn/progress'
import type { Exam } from '../../core/plan/view'
import { FRESH_MS } from '../../core/school/feeds'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Section } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { useLearn, useNow } from '../hooks'
import { Mascot } from '../mascot/Mascot'
import { ui, useUi } from '../state'
import { Builds } from './Builds'
import { Guide } from './Guide'
import { barTexts } from './folder'
import { buildsOf, rowOf, subjectRows, type SubjectRow } from './overview'
import { study } from './play'
import { ReadyRing } from './ReadyRing'
import { SetPage } from './SetPage'
import { SubjectPage } from './SubjectPage'
import { examDay, factsOf } from './words'

export function Learn() {
  const place = useUi((s) => s.learn)
  const s = useLearn()
  const gone = place?.type === 'subject' ? !s.subjects[place.id] || s.subjects[place.id].deletedAt : place?.type === 'set' ? !s.sets[place.id] || s.sets[place.id].deletedAt : false
  if (!place || gone) return <Overview />
  if (place.type === 'guide') return <Guide />
  return place.type === 'set' ? <SetPage key={place.id} id={place.id} /> : <SubjectPage key={place.id} id={place.id} />
}

function Overview() {
  const t = useT()
  const app = useApp()
  const s = useLearn()
  const now = useNow()
  const tasks = useEnsemble((st) => st.tasks)
  const rows = subjectRows(s, now)
  const open = uncovered(s, now)
  const builds = buildsOf(tasks, now)
  const step = nextStep(s, now)
  const empty = !rows.length
  const fromTeams = useFromTeams()
  useEffect(() => void app.feeds.refresh(FRESH_MS), [app])
  return (
    <Page
      title={t('screen.learn')}
      onBack={() => ui.set({ screen: ui.get().back, back: null })}
      action={
        !empty && (
          <button className="round round--small" onClick={() => ui.openTopic()} aria-label={t('learn.new')}>
            <Plus size={20} />
          </button>
        )
      }
    >
      {empty ? !builds.length && <Begin /> : <Hero step={step} rows={rows} />}
      <Builds tasks={builds} />
      {!empty && (
        <Section title={t('learn.subjects')}>
          {rows.map((row) => (
            <SubjectLine key={row.subject.id} row={row} now={now} />
          ))}
          {app.material.here && (
            <button className="row-item row-item--action row-item--add" onClick={fromTeams}>
              <Plus size={18} /> {t('teams.addSubject')}
            </button>
          )}
        </Section>
      )}
      {open.length > 0 && (
        <Section title={t('learn.examsOpen')}>
          {open.map((exam) => (
            <ExamLine key={exam.id} exam={exam} now={now} />
          ))}
        </Section>
      )}
      <Section>
        <button className="row-item row-item--action" onClick={() => ui.set({ learn: { type: 'guide' } })}>
          <span className="row-item__text">
            <span className="row-item__label">{t('learn.guide')}</span>
            <span className="row-item__hint">{t('learn.guideHint')}</span>
          </span>
          <ChevronRight size={18} className="row-item__icon" />
        </button>
        {!empty && !rows.some((r) => r.subject.name === EXAMPLE) && (
          <button className="row-item row-item--action" onClick={addExample}>
            <span className="row-item__text">
              <span className="row-item__label">{t('learn.example')}</span>
              <span className="row-item__hint">{t('learn.exampleHint')}</span>
            </span>
            <ChevronRight size={18} className="row-item__icon" />
          </button>
        )}
      </Section>
    </Page>
  )
}

const EXAMPLE = /^Fach: (.+)$/m.exec(example)![1]
const addExample = () => ui.openSet(saveSet(readSet(example).set).set.id)

function useFromTeams() {
  const t = useT()
  const app = useApp()
  return () => void app.material.pick(null, barTexts(t)).then((linking) => ui.set({ linking }), ui.fail)
}

function Begin() {
  const t = useT()
  const app = useApp()
  const fromTeams = useFromTeams()
  const lively = useEnsemble((s) => s.settings.motion === 'full')
  return (
    <div className="learn-begin">
      <Mascot activity="read" animate={lively} size={120} />
      <h1>{t('learn.beginTitle')}</h1>
      <p>{t('learn.beginText')}</p>
      <div className="learn-begin__do">
        <button className="btn btn--primary" onClick={() => ui.openTopic()}>
          {t('learn.new')}
        </button>
        {app.material.here && (
          <button className="btn btn--ghost" onClick={fromTeams}>
            {t('teams.addSubject')}
          </button>
        )}
        <button className="btn btn--ghost" onClick={addExample}>
          {t('learn.example')}
        </button>
      </div>
    </div>
  )
}

function Hero({ step, rows }: { step: Step | null; rows: SubjectRow[] }) {
  const t = useT()
  const s = useLearn()
  const now = useNow()
  const lang = useEnsemble((st) => st.settings.language)
  const lively = useEnsemble((st) => st.settings.motion === 'full')
  const subject = step && s.subjects[step.subject]
  const known = rows.find((r) => r.level.total)
  if (!subject) {
    if (!known) return null
    const later = rows.reduce((n, r) => n + rowOf(s, r.subject, now + 86_400_000).level.due, 0)
    return (
      <div className="learn-hero">
        <Mascot activity="coffee" animate={lively} size={92} />
        <div>
          <h1>{t('learn.clear')}</h1>
          <p>{later ? t(later === 1 ? 'learn.tomorrowOne' : 'learn.tomorrow', { n: later }) : t('learn.nothingTomorrow')}</p>
          <button className="btn btn--ghost" onClick={() => study.start(known.sets.map((x) => x.id), 'learn')}>
            {t('learn.anyway')}
          </button>
        </div>
      </div>
    )
  }
  const { exam, due, fresh } = step
  return (
    <div className="learn-hero">
      <Mascot activity="read" animate={lively} size={92} />
      <div>
        <h1>{t('learn.learnSubject', { subject: subject.name })}</h1>
        <p>{factsOf({ exam: exam && examDay(exam, dayKey(now), t, lang), due, fresh }, t)}</p>
        <button className="btn btn--primary" onClick={() => study.start(step.sets, 'learn')}>
          {t('learn.go')}
        </button>
      </div>
    </div>
  )
}

function SubjectLine({ row: { subject, exam, level }, now }: { row: SubjectRow; now: number }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const facts = level.total ? factsOf({ exam: exam && examDay(exam, dayKey(now), t, lang), due: level.due, fresh: level.fresh }, t) : t('learn.noSet')
  return (
    <button className="row-item row-item--action learn-row" onClick={() => ui.set({ learn: { type: 'subject', id: subject.id } })}>
      <ReadyRing share={level.ready} quiet={!level.total} />
      <span className="row-item__text">
        <span className="row-item__label">{subject.long ?? subject.name}</span>
        <span className="row-item__hint">{facts}</span>
      </span>
      <ChevronRight size={18} className="row-item__icon" />
    </button>
  )
}

function ExamLine({ exam, now }: { exam: Exam; now: number }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  return (
    <div className="row-item">
      <span className="row-item__text">
        <span className="row-item__label">{exam.title}</span>
        <span className="row-item__hint">{[t('learn.exam', { day: examDay(exam, dayKey(now), t, lang) }), exam.note].filter(Boolean).join(', ')}</span>
      </span>
      <button className="btn btn--ghost btn--small" onClick={() => ui.openTopic({ subject: exam.subject, topic: exam.note?.trim() })}>
        {t('learn.build')}
      </button>
    </div>
  )
}
