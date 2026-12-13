import { useState } from 'react'
import { HAND_OVER } from '../../core/activity'
import type { Approval, Message } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { HandIcon } from '../icons'
import { activityLabel } from './activity'

export function useApprovalState(message: Message | undefined): Approval['state'] | 'expired' | undefined {
  const app = useApp()
  const jobState = useEnsemble((s) => (message?.jobId ? s.jobs[message.jobId]?.state : undefined))
  const approval = message?.approval
  if (!approval) return undefined
  const live = approval.state === 'pending' && jobState === 'running' && app.runner.isRunning(message.jobId!)
  return approval.state === 'pending' && !live ? 'expired' : approval.state
}

export function ApprovalCard({ message }: { message: Message & { approval: Approval } }) {
  const t = useT()
  const app = useApp()
  const [open, setOpen] = useState(false)
  const state = useApprovalState(message)!
  const { approval } = message
  if (approval.tool === HAND_OVER) return <HandOverCard message={message} state={state} />
  return (
    <div className={`approval approval--${state}`}>
      <div className="approval__head">
        <HandIcon size={16} />
        <span>{t('approval.title')}</span>
      </div>
      <div className="approval__action">{activityLabel(t, approval.label)}</div>
      {approval.target && <div className="approval__target">{approval.target}</div>}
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

function HandOverCard({ message, state }: { message: Message & { approval: Approval }; state: Approval['state'] | 'expired' }) {
  const t = useT()
  const app = useApp()
  return (
    <div className={`approval approval--${state}`}>
      <div className="approval__head">
        <HandIcon size={16} />
        <span>{t('handover.title')}</span>
      </div>
      <div className="approval__action">{message.approval.target}</div>
      {state === 'pending' ? (
        <div className="approval__buttons">
          <button className="btn btn--ghost" onClick={() => app.runner.respondApproval(message.id, false)}>
            {t('handover.cancel')}
          </button>
          <button className="btn btn--primary" onClick={() => app.runner.respondApproval(message.id, true)}>
            {t('handover.done')}
          </button>
        </div>
      ) : (
        <div className="approval__state">{t(state === 'expired' ? 'approval.expired' : `handover.${state}`)}</div>
      )}
    </div>
  )
}
