import { TriangleAlert } from 'lucide-react'
import type { Task } from '../../core/types'
import { useNow } from '../hooks'
import { SpinnerIcon } from '../icons'
import { ui } from '../state'
import { useTaskLine } from '../tasks/useTaskLine'

export function Builds({ tasks }: { tasks: Task[] }) {
  if (!tasks.length) return null
  return (
    <div className="builds">
      {tasks.map((task) => (
        <BuildLine key={task.id} task={task} />
      ))}
    </div>
  )
}

function BuildLine({ task }: { task: Task }) {
  const now = useNow()
  const line = useTaskLine(task, now)
  return (
    <button className="build" onClick={() => ui.set({ taskId: task.id })}>
      {task.status === 'failed' ? <TriangleAlert size={18} /> : <SpinnerIcon size={18} className="spin" />}
      <span className="row-item__text">
        <span className="row-item__label">{task.title}</span>
        <span className="row-item__hint">{line}</span>
      </span>
    </button>
  )
}
