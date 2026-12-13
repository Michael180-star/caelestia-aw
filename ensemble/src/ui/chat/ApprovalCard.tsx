import { useState } from 'react'
import type { Message } from '../../core/types'
import { describeTool } from '../../core/activity'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { HandIcon } from '../icons'
import { activityLabel } from './activity'

export function ApprovalCard({ message }: { message: Message & { approval: NonNullable<Message['approval']> } }) {
  const t = useT()
  const app = useApp()
  const [open, setOpen] = useState(false)
  const jobState = useEnsemble((s) => (message.jobId ? s.jobs[message.jobId]?.state : undefined))
  const { approval } = message
  let input: Record<string, unknown> = {}
  try {
    input = JSON.parse(approval.detail) as Record<string, unknown>
  } catch {
    input = {}
  }
  const { label, detail } = describeTool(approval.tool, input)
  const live = approval.state === 'pending' && jobState === 'running' && app.runner.isRunning(message.jobId!)
  const state = approval.state === 'pending' && !live ? 'expired' : approval.state
  return (
    <div className={`approval approval--${state}`}>
      <div className="approval__head">
        <HandIcon size={16} />
        <span>{t('approval.title')}</span>
      </div>
      <div className="approval__action">{activityLabel(t, label)}</div>
      {detail && <div className="approval__target">{detail}</div>}
      <button className="approval__more" onClick={() => setOpen((o) => !o)}>
        {open ? t('approval.less') : t('approval.more')}
      </button>
      {open && <pre className="approval__detail">{approval.detail}</pre>}
      {state === 'pending' ? (
        <div className="approval__buttons">
          <button className="btn btn--ghost" onClick={() => app.runner.respondApproval(message.id, false)}>
            {t('approval.deny')}
          </button>
          <button className="btn btn--primary" onClick={() => app.runner.respondApproval(message.id, true)}>
            {t('approval.allow')}
          </button>
        </div>
      ) : (
        <div className="approval__state">{t(`approval.${state}`)}</div>
      )}
    </div>
  )
}
