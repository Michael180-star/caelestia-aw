import type { Task } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { activityLabel } from '../chat/activity'
import { clockTime, relative } from '../format'

export function useTaskLine(task: Task, now: number): string {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const account = useEnsemble((s) => s.accounts.find((a) => a.id === task.session?.accountId)?.name)
  const live = useEnsemble((s) => {
    const job = Object.values(s.jobs).find((j) => j.taskId === task.id && j.state === 'running')
    return job ? s.live[job.id]?.activity : null
  })
  switch (task.status) {
    case 'running':
      return [t('task.running'), live ? activityLabel(t, live) : account].filter(Boolean).join(' · ')
    case 'queued':
      return t('task.queued')
    case 'waiting':
      return task.waitUntil ? t('task.pausedUntil', { time: clockTime(task.waitUntil, lang) }) : t('task.waiting')
    case 'needs-you':
      return t('task.needsYou')
    case 'saved':
      return t('task.saved')
    case 'done':
      return `${t('task.done')} · ${relative(task.finishedAt ?? task.updatedAt, now, lang)}`
    case 'failed':
      return t('task.failed')
    case 'cancelled':
      return t('task.cancelled')
  }
}
