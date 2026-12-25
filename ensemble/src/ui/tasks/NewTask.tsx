import { Camera, Paperclip } from 'lucide-react'
import { createTask } from '../../core/actions'
import { useT } from '../../i18n'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { Tray } from '../files/Files'
import { useAttach } from '../files/pick'
import { titleFrom } from '../format'
import { NEW, ui, useDraft, useUi } from '../state'

export function NewTask() {
  const t = useT()
  const app = useApp()
  const threadId = useUi((s) => s.threadId)
  const { text: goal, files, loading } = useDraft(NEW)
  const attach = useAttach(NEW)
  const text = goal.trim()
  const blocked = !text || loading.length > 0
  const close = () => ui.set({ newTask: false })
  const create = (start: boolean) => {
    if (!ui.get().newTask) return
    const task = createTask({ title: titleFrom(text), goal: text, threadId, files, status: start ? 'queued' : 'saved' })
    if (start) app.runner.startTask(task.id)
    ui.set({ newTask: false, tab: 'tasks' })
  }
  return (
    <Sheet
      title={t('tasks.new')}
      onClose={close}
      footer={
        <>
          <button className="btn btn--ghost" disabled={blocked} onClick={() => create(false)}>
            {t('tasks.saveForLater')}
          </button>
          <button className="btn btn--primary" disabled={blocked} onClick={() => create(true)}>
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
        onChange={(e) => ui.edit(NEW, { text: e.target.value })}
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
      />
      <Tray target={NEW} />
      <div className="attach">
        <button className="pill-btn" onClick={attach.files}>
          <Paperclip size={16} /> {t('files.attach')}
        </button>
        {attach.photo && (
          <button className="pill-btn" onClick={attach.photo}>
            <Camera size={16} /> {t('files.photo')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
