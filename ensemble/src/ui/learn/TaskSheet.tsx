import { useState } from 'react'
import { report, removeTask, saveTask } from '../../core/learn/actions'
import { printExercise, readExercise } from '../../core/learn/format'
import { turnOf } from '../../core/learn/turn'
import type { Exercise, StudySet } from '../../core/learn/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Sheet } from '../components/Sheet'
import { Prose } from '../math/Rich'
import { ui } from '../state'
import { Figure } from './round/Figure'
import { Reasons, Solution } from './round/Told'
import { pointIn } from './session'

export function TaskSheet({ set, task, onClose }: { set: StudySet; task: Exercise; onClose: () => void }) {
  const t = useT()
  const point = useEnsemble((s) => pointIn(s.settings.language))
  const [draft, setDraft] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [seed] = useState(() => Math.floor(Math.random() * 1e6))
  const turn = turnOf(set, { set: set.id, task: task.id, seed, form: 'plain', again: false }, point)
  const complaint = set.reported?.[task.id]
  const save = () => {
    const read = readExercise(draft ?? '', task.topic)
    if (!read.task) return setProblem(read.problem || t('learn.unreadable'))
    saveTask(set.id, { ...read.task, id: task.id })
    onClose()
  }
  const remove = () => {
    onClose()
    removeTask(set.id, task.id)
    ui.toast(t('learn.removed'), { label: t('common.undo'), run: () => saveTask(set.id, task) })
  }
  return (
    <Sheet
      title={task.topic}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost btn--danger item-sheet__remove" onClick={remove}>
            {t('common.delete')}
          </button>
          {draft === null ? (
            <button className="btn btn--ghost" onClick={() => setDraft(printExercise(task))}>
              {t('learn.edit')}
            </button>
          ) : (
            <button className="btn btn--primary" onClick={save}>
              {t('common.save')}
            </button>
          )}
        </>
      }
    >
      {complaint !== undefined && (
        <div className="learn-open">
          <p>{complaint || t('learn.reportedThis')}</p>
          <button className="btn btn--ghost btn--small" onClick={() => report(set.id, task.id, null)}>
            {t('learn.isFine')}
          </button>
        </div>
      )}
      {draft === null
        ? turn && (
            <div className="task-view">
              {turn.play.type !== 'gaps' && <Prose className="study__ask" text={turn.ask} />}
              {task.figure && <Figure svg={task.figure} label={t('learn.figure')} />}
              <Solution turn={turn} />
              <Reasons turn={turn} />
            </div>
          )
        : (
            <>
              <textarea className="field field--area field--doc" autoFocus rows={12} value={draft} aria-label={t('learn.edit')} spellCheck={false} onChange={(e) => setDraft(e.target.value)} />
              {problem ? <p className="form-problem">{problem}</p> : <p className="form-note">{t('learn.editHint')}</p>}
            </>
          )}
    </Sheet>
  )
}
