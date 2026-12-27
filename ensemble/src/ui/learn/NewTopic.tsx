import { useState } from 'react'
import { Camera, FolderOpen, Paperclip } from 'lucide-react'
import { createTask } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { addSubject, findSubject } from '../../core/learn/actions'
import { buildGoal } from '../../core/learn/build'
import { withCopies } from '../../core/learn/material'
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
import { barTexts } from './folder'
import { timetable } from './overview'
import { SubjectField } from './SubjectField'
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
  const fromTeams = async () => {
    if (!name) return ui.toast(t('teams.subjectFirst'))
    const { id, folder } = known ?? addSubject(name)
    if (folder || (await app.material.connect(id, null, barTexts(t)))) ui.set({ folder: { id, add: true } })
  }
  const build = async () => {
    const all = await withCopies(app.files, files)
    if (!ui.get().newTopic) return
    const goal = buildGoal({ subject: known?.name ?? name, topic, files: all.map((f) => f.name), exam, wish: '', today: dayKey(now) })
    const task = createTask({ title: t('learn.taskTitle', { topic: topic ? titleFrom(topic) : name || files[0].name }), goal, threadId: MAIN_THREAD, files: all, learn: known?.name ?? name })
    app.runner.startTask(task.id)
    ui.edit(LEARN, BLANK)
    ui.set((st) => ({ newTopic: null, screen: 'learn', back: st.screen === 'learn' ? st.back : st.screen, learn: known ? { type: 'subject', id: known.id } : null }))
  }
  return (
    <Sheet
      title={t('learn.new')}
      onClose={close}
      footer={
        <button className="btn btn--primary" disabled={blocked} onClick={() => void build()}>
          {t('learn.build')}
        </button>
      }
    >
      <SubjectField value={subject} names={names} hint={exam && t('learn.forExam', { title: exam.title, day: examDay(exam, dayKey(now), t, lang) })} onChange={setSubject} />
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
          {app.material.here && (
            <button className="pill-btn" onClick={() => void fromTeams().catch(ui.fail)}>
              <FolderOpen size={16} /> {t('teams.from')}
            </button>
          )}
          <DictateButton target={LEARN} />
        </div>
      </Field>
    </Sheet>
  )
}
