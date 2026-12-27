import { useState } from 'react'
import { Camera, Paperclip } from 'lucide-react'
import { createTask } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { findSubject } from '../../core/learn/actions'
import { buildGoal } from '../../core/learn/build'
import { examOf, subjectsOf } from '../../core/learn/progress'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Field } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { Tray } from '../files/Files'
import { useAttach } from '../files/pick'
import { titleFrom } from '../format'
import { useLearn, useNow } from '../hooks'
import { BLANK, LEARN, ui, useDraft, useUi } from '../state'
import { DictateButton, DictateState } from '../voice/Dictate'
import { timetable } from './overview'
import { examDay } from './words'

const MOST = 10

export function NewTopic() {
  const t = useT()
  const app = useApp()
  const s = useLearn()
  const now = useNow()
  const lang = useEnsemble((st) => st.settings.language)
  const start = useUi((st) => st.newTopic)
  const { text, files, loading } = useDraft(LEARN)
  const attach = useAttach(LEARN)
  const [subject, setSubject] = useState(() => (start?.subject ? (findSubject(start.subject)?.name ?? start.subject) : ''))
  const names = [...new Set([...subjectsOf(s).map((x) => x.name), ...timetable(s, now)])].slice(0, MOST)
  const name = subject.trim()
  const known = name ? findSubject(name) : null
  const exam = name ? examOf(s, known ?? { name }, now) : null
  const topic = text.trim()
  const blocked = loading.length > 0 || (!topic && !files.length)
  const close = () => ui.set({ newTopic: null })
  const build = () => {
    if (!ui.get().newTopic) return
    const goal = buildGoal({ subject: known?.name ?? name, topic, files: files.map((f) => f.name), exam, wish: '', today: dayKey(now) })
    const task = createTask({ title: t('learn.taskTitle', { topic: topic ? titleFrom(topic) : name || files[0].name }), goal, threadId: MAIN_THREAD, files, learn: known?.name ?? name })
    app.runner.startTask(task.id)
    ui.edit(LEARN, BLANK)
    ui.set((st) => ({ newTopic: null, screen: 'learn', back: st.screen === 'learn' ? st.back : st.screen, learn: known ? { type: 'subject', id: known.id } : null }))
  }
  return (
    <Sheet
      title={t('learn.new')}
      onClose={close}
      footer={
        <button className="btn btn--primary" disabled={blocked} onClick={build}>
          {t('learn.build')}
        </button>
      }
    >
      <Field label={t('learn.subject')} hint={exam && t('learn.forExam', { title: exam.title, day: examDay(exam, dayKey(now), t, lang) })}>
        {names.length > 0 && (
          <div className="when-kinds when-kinds--plain subject-chips" role="radiogroup">
            {names.map((x) => (
              <button key={x} role="radio" aria-checked={x === subject} className={`when-kind${x === subject ? ' is-on' : ''}`} onClick={() => setSubject(x === subject ? '' : x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        <input className="field" value={subject} maxLength={60} placeholder={t('learn.subjectExample')} aria-label={t('learn.subject')} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field label={t('learn.topic')}>
        <textarea className="field field--area" autoFocus rows={3} value={text} placeholder={t('learn.topicExample')} aria-label={t('learn.topic')} onChange={(e) => ui.edit(LEARN, { text: e.target.value })} />
        <DictateState target={LEARN} />
      </Field>
      <Field label={t('learn.material')} hint={!files.length && t('learn.materialHint')}>
        <Tray target={LEARN} />
        <div className="attach">
          <button className="pill-btn" onClick={attach.files}>
            <Paperclip size={16} /> {t('files.attach')}
          </button>
          {attach.photo && (
            <button className="pill-btn" onClick={attach.photo}>
              <Camera size={16} /> {t('files.photo')}
            </button>
          )}
          <DictateButton target={LEARN} />
        </div>
      </Field>
    </Sheet>
  )
}
