import { GraduationCap } from 'lucide-react'
import type { Task } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { CheckIcon, HandIcon, SpinnerIcon } from '../icons'
import { ui } from '../state'

type ChipTone = 'needs' | 'running' | 'done' | 'idle'

export function chipTone(status: Task['status'] | undefined): ChipTone {
  switch (status) {
    case 'needs-you':
    case 'failed':
      return 'needs'
    case 'running':
    case 'queued':
    case 'waiting':
      return 'running'
    case 'done':
      return 'done'
    default:
      return 'idle'
  }
}

export function StatusGlyph({ tone, size = 14 }: { tone: ChipTone; size?: number }) {
  if (tone === 'needs') return <HandIcon size={size} />
  if (tone === 'running') return <SpinnerIcon size={size} className="spin" />
  return <CheckIcon size={size} />
}

export function TaskChip({ id, label }: { id: string; label?: string }) {
  const task = useEnsemble((s) => s.tasks[id])
  const tone = chipTone(task?.status)
  return (
    <button className={`chip chip--${tone}`} onClick={() => ui.set({ taskId: id })} disabled={!task}>
      <span className="chip__glyph">
        <StatusGlyph tone={tone} size={12} />
      </span>
      <span className="chip__label">{label ?? task?.title}</span>
    </button>
  )
}

export function SetChip({ id, label }: { id: string; label: string }) {
  return (
    <button className="chip chip--idle" onClick={() => ui.openSet(id)}>
      <span className="chip__glyph">
        <GraduationCap size={12} />
      </span>
      <span className="chip__label">{label}</span>
    </button>
  )
}
