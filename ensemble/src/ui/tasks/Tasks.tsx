import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Task } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT, type Key } from '../../i18n'
import { chipTone, StatusGlyph } from '../chat/TaskChip'
import { useNow } from '../hooks'
import { ui } from '../state'
import { useTaskLine } from './useTaskLine'

const HISTORY_PAGE = 30

const SECTIONS: { key: Key; match: (t: Task) => boolean }[] = [
  { key: 'tasks.needsYou', match: (t) => t.status === 'needs-you' },
  { key: 'tasks.active', match: (t) => t.status === 'running' || t.status === 'queued' || t.status === 'waiting' },
  { key: 'tasks.saved', match: (t) => t.status === 'saved' },
  { key: 'tasks.history', match: (t) => t.status === 'done' || t.status === 'failed' || t.status === 'cancelled' },
]

export function Tasks() {
  const t = useT()
  const all = useEnsemble((s) => s.tasks)
  const now = useNow()
  const [historyShown, setHistoryShown] = useState(HISTORY_PAGE)
  const tasks = useMemo(() => Object.values(all).filter((x) => !x.deletedAt), [all])
  const sections = SECTIONS.map(({ key, match }) => ({
    key,
    items: tasks.filter(match).sort((a, b) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt)),
  }))

  return (
    <div className="view">
      <div className="view__head">
        <h1>{t('tab.tasks')}</h1>
        <button className="pill-btn" onClick={() => ui.set({ newTask: '' })}>
          <Plus size={16} /> {t('tasks.new')}
        </button>
      </div>
      {!tasks.length && <p className="empty">{t('tasks.empty')}</p>}
      {sections.map(({ key, items }) => {
        if (!items.length) return null
        const history = key === 'tasks.history'
        const shown = history ? items.slice(0, historyShown) : items
        return (
          <section key={key} className={`list-section${key === 'tasks.needsYou' ? ' list-section--needs' : ''}`}>
            <h2>
              {t(key)} <span>{items.length}</span>
            </h2>
            <div className="list">
              {shown.map((task) => (
                <TaskRow key={task.id} task={task} now={now} />
              ))}
            </div>
            {history && items.length > historyShown && (
              <button className="list-more" onClick={() => setHistoryShown((n) => n + HISTORY_PAGE)}>
                {t('common.more')}
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}

function TaskRow({ task, now }: { task: Task; now: number }) {
  const line = useTaskLine(task, now)
  const tone = chipTone(task.status)
  return (
    <button className="list-row" onClick={() => ui.set({ taskId: task.id })}>
      <span className={`glyph glyph--${tone}${task.status === 'failed' ? ' glyph--failed' : ''}`}>
        <StatusGlyph tone={tone} size={15} />
      </span>
      <span className="list-row__text">
        <span className="list-row__title">{task.title}</span>
        <span className="list-row__sub">{line}</span>
      </span>
    </button>
  )
}
