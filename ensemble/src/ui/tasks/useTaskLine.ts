import { HAND_OVER } from '../../core/activity'
import type { Message, Task } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { activityLabel } from '../chat/activity'
import { useApprovalState } from '../chat/ApprovalCard'
import { clockTime, relative } from '../format'

export function useTaskLine(task: Task, now: number): string {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const account = useEnsemble((s) => s.accounts.find((a) => a.id === task.session?.accountId)?.name)
  const live = useEnsemble((s) => {
    const job = Object.values(s.jobs).find((j) => j.taskId === task.id && j.state === 'running')
    return job ? s.live[job.id]?.activity : null
  })
  const ask = useEnsemble((s) => (task.status === 'needs-you' ? latestAsk(s.messages, task.id) : undefined))
  const approval = useApprovalState(ask)
  switch (task.status) {
    case 'running':
      return [t('task.running'), live ? activityLabel(t, live) : account].filter(Boolean).join(' · ')
    case 'queued':
      return t('task.queued')
    case 'waiting':
      return task.waitUntil ? t('task.pausedUntil', { time: clockTime(task.waitUntil, lang) }) : t('task.waiting')
    case 'needs-you':
      if (approval === 'pending') return [t(ask?.approval?.tool === HAND_OVER ? 'task.handOver' : 'task.approve'), ask?.approval?.target].filter(Boolean).join(' · ')
      return ask?.kind === 'question' ? firstLine(ask.text) : t('task.needsYou')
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

function latestAsk(messages: Record<string, Message>, taskId: string): Message | undefined {
  let latest: Message | undefined
  for (const m of Object.values(messages)) {
    const asks = m.kind === 'question' || m.kind === 'approval' || m.kind === 'limit'
    if (asks && !m.deletedAt && m.taskRefs?.includes(taskId) && (!latest || m.createdAt > latest.createdAt)) latest = m
  }
  return latest
}

const firstLine = (text: string) => text.trim().split('\n')[0].replace(/[*`#>]/g, '').trim()
