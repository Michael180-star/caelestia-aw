import type { ReactNode } from 'react'
import type { DayMark } from '../../core/plan/streak'

export function Ring({ mark, progress, children }: { mark: DayMark; progress: { done: number; total: number }; children: ReactNode }) {
  const left = progress.total ? 1 - progress.done / progress.total : 1
  return (
    <span className={`ring ring--${mark ?? 'none'}`}>
      {mark === 'open' && (
        <svg viewBox="0 0 36 36" aria-hidden>
          <circle cx="18" cy="18" r="16.5" />
          <circle cx="18" cy="18" r="16.5" pathLength="1" className="ring__done" style={{ strokeDashoffset: left }} />
        </svg>
      )}
      <span>{children}</span>
    </span>
  )
}
