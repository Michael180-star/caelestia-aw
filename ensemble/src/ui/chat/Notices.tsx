import { AlertCircle, Hourglass } from 'lucide-react'
import type { Message } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { clockTime } from '../format'
import { ui } from '../state'
import { splitLinks } from './links'

export function LimitNotice({ message }: { message: Message }) {
  const t = useT()
  const app = useApp()
  const lang = useEnsemble((s) => s.settings.language)
  const job = useEnsemble((s) => (message.jobId ? s.jobs[message.jobId] : undefined))
  const taskId = message.taskRefs?.[0]
  const waiting = job?.state === 'waiting'
  const reason = message.text
  if (reason === 'budget') {
    return (
      <div className="notice">
        <Hourglass size={16} />
        <span>{t('limit.budget')}</span>
        {taskId && (
          <button className="notice__action" onClick={() => app.runner.startTask(taskId)}>
            {t('limit.continue')}
          </button>
        )}
      </div>
    )
  }
  if (!waiting) return <div className="notice notice--past">{t('limit.over')}</div>
  const time = job.waitUntil ? clockTime(job.waitUntil, lang) : ''
  const text = reason === 'limits' ? t(time ? 'limit.until' : 'limit.soon', { time }) : reason === 'retry' ? t('limit.retry', { time }) : t(reason === 'accounts' ? 'limit.accounts' : 'limit.noEngine')
  return (
    <div className="notice notice--live">
      <Hourglass size={16} />
      <span>{text}</span>
      {reason !== 'limits' && (
        <button className="notice__action" onClick={() => ui.set({ screen: 'accounts' })}>
          {t('limit.openAccounts')}
        </button>
      )}
    </div>
  )
}

export function ErrorNotice({ message }: { message: Message }) {
  const t = useT()
  const app = useApp()
  const taskId = message.taskRefs?.[0]
  return (
    <div className="notice notice--error">
      <AlertCircle size={16} />
      <span>
        {t('error.title')}
        <small>
          {splitLinks(message.text).map(({ text, url }, i) =>
            url ? (
              <button key={i} className="notice__link" onClick={() => void app.platform.openExternal(url)}>
                {text}
              </button>
            ) : (
              text
            ),
          )}
        </small>
      </span>
      {taskId && (
        <button className="notice__action" onClick={() => app.runner.startTask(taskId)}>
          {t('error.retry')}
        </button>
      )}
    </div>
  )
}
