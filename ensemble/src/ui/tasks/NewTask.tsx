import { useState } from 'react'
import { createTask } from '../../core/actions'
import { useT } from '../../i18n'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { titleFrom } from '../format'
import { ui, useUi } from '../state'

export function NewTask({ template }: { template: string }) {
  const t = useT()
  const app = useApp()
  const threadId = useUi((s) => s.threadId)
  const [goal, setGoal] = useState(template)
  const text = goal.trim()
  const close = () => ui.set({ newTask: null })
  const create = (start: boolean) => {
    if (!text) return
    const task = createTask({ title: titleFrom(text), goal: text, threadId, status: start ? 'queued' : 'saved' })
    if (start) app.runner.startTask(task.id)
    ui.set({ newTask: null, tab: 'tasks' })
  }
  return (
    <Sheet
      title={t('tasks.new')}
      onClose={close}
      footer={
        <>
          <button className="btn btn--ghost" disabled={!text} onClick={() => create(false)}>
            {t('tasks.saveForLater')}
          </button>
          <button className="btn btn--primary" disabled={!text} onClick={() => create(true)}>
            {t('tasks.startNow')}
          </button>
        </>
      }
    >
      <textarea
        className="field field--area"
        autoFocus
        rows={6}
        value={goal}
        placeholder={t('tasks.goalPlaceholder')}
        onChange={(e) => setGoal(e.target.value)}
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
      />
    </Sheet>
  )
}
