import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronRight, Pencil, Plus } from 'lucide-react'
import { patchSubject, removeSubject } from '../../core/learn/actions'
import { levelOf, scopeOf, setsOf, stepFor, subjectLevel } from '../../core/learn/progress'
import type { StudySet, StudySubject } from '../../core/learn/types'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Field, Section } from '../components/Form'
import { Page } from '../components/Page'
import { Sheet } from '../components/Sheet'
import { useLearn, useNow } from '../hooks'
import { ui } from '../state'
import { Builds } from './Builds'
import { MaterialNews, MaterialSection } from './Material'
import { buildsOf } from './overview'
import { Ready } from './Ready'
import { ReadyRing } from './ReadyRing'
import { examDay, factsOf } from './words'

export function SubjectPage({ id }: { id: string }) {
  const t = useT()
  const s = useLearn()
  const now = useNow()
  const lang = useEnsemble((st) => st.settings.language)
  const tasks = useEnsemble((st) => st.tasks)
  const [editing, setEditing] = useState(false)
  const subject = s.subjects[id]
  const scope = scopeOf(s, subject, now)
  const { exam, asked, all } = scope
  const sets = setsOf(s, id)
  const builds = buildsOf(tasks, now, subject.name)
  return (
    <Page
      title={subject.long ?? subject.name}
      onBack={() => ui.set({ learn: null })}
      action={
        <button className="round round--small" onClick={() => setEditing(true)} aria-label={t('learn.editSubject')}>
          <Pencil size={17} />
        </button>
      }
    >
      {all.length > 0 && <Ready level={subjectLevel(s, scope, now)} exam={asked.length ? exam : null} sets={(asked.length ? asked : all).map((x) => x.id)} first={stepFor(s, subject, now)?.sets} now={now} />}
      <Builds tasks={builds} />
      {exam && !asked.length && (
        <div className="learn-open">
          <p>
            <strong>{exam.title}</strong> {t('learn.examOpen', { day: examDay(exam, dayKey(now), t, lang) })}
          </p>
          <button className="btn btn--primary btn--small" onClick={() => ui.openTopic({ subject: subject.name, topic: exam.note?.trim() })}>
            {t('learn.build')}
          </button>
        </div>
      )}
      <MaterialNews id={id} />
      <Section title={t('learn.topics')}>
        {sets.map((set) => (
          <SetLine key={set.id} set={set} now={now} />
        ))}
        <button className="row-item row-item--action row-item--add" onClick={() => ui.openTopic({ subject: subject.name })}>
          <Plus size={18} /> {t('learn.new')}
        </button>
      </Section>
      <MaterialSection id={id} />
      <AnimatePresence>{editing && <SubjectSheet key="edit" subject={subject} onClose={() => setEditing(false)} />}</AnimatePresence>
    </Page>
  )
}

function SetLine({ set, now }: { set: StudySet; now: number }) {
  const t = useT()
  const s = useLearn()
  const level = levelOf(s, [set], now, null)
  return (
    <button className="row-item row-item--action learn-row" onClick={() => ui.set({ learn: { type: 'set', id: set.id } })}>
      <ReadyRing share={level.ready} quiet={!level.seen} />
      <span className="row-item__text">
        <span className="row-item__label">{set.title}</span>
        <span className="row-item__hint">{factsOf({ exam: null, due: level.due, fresh: level.fresh }, t)}</span>
      </span>
      <ChevronRight size={18} className="row-item__icon" />
    </button>
  )
}

function SubjectSheet({ subject, onClose }: { subject: StudySubject; onClose: () => void }) {
  const t = useT()
  const [name, setName] = useState(subject.name)
  const [long, setLong] = useState(subject.long ?? '')
  const save = () => {
    if (name.trim()) patchSubject(subject.id, { name: name.trim(), long: long.trim() || undefined })
    onClose()
  }
  const remove = async () => {
    if (!(await ui.confirm(t('learn.removeSubjectAsk', { name: subject.name }), t('common.delete')))) return
    ui.set({ learn: null })
    removeSubject(subject.id)
  }
  return (
    <Sheet
      title={t('learn.editSubject')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost btn--danger item-sheet__remove" onClick={() => void remove()}>
            {t('common.delete')}
          </button>
          <button className="btn btn--primary" disabled={!name.trim()} onClick={save}>
            {t('common.save')}
          </button>
        </>
      }
    >
      <Field label={t('learn.shortName')} hint={t('learn.shortNameHint')}>
        <input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </Field>
      <Field label={t('learn.longName')}>
        <input className="field" value={long} maxLength={80} onChange={(e) => setLong(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </Field>
    </Sheet>
  )
}
