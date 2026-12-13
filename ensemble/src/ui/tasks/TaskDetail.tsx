import { useMemo, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import type { Message, Task } from '../../core/types'
import { patchTask } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { ApprovalCard } from '../chat/ApprovalCard'
import { activityText } from '../chat/activity'
import { Markdown } from '../chat/Markdown'
import { chipTone, StatusGlyph } from '../chat/TaskChip'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { stamp, usd } from '../format'
import { useNow } from '../hooks'
import { OutputRow } from '../make/OutputRow'
import { ui } from '../state'
import { useTaskLine } from './useTaskLine'

const ACTIVE = new Set(['running', 'queued', 'waiting', 'needs-you'])

export function TaskDetail({ id }: { id: string }) {
  const task = useEnsemble((s) => s.tasks[id])
  return task && !task.deletedAt ? <TaskSheet task={task} /> : null
}

function TaskSheet({ task }: { task: Task }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const id = task.id
  const lang = useEnsemble((s) => s.settings.language)
  const account = useEnsemble((s) => s.accounts.find((a) => a.id === task.session?.accountId))
  const outputs = useEnsemble((s) => s.outputs)
  const messages = useEnsemble((s) => s.messages)
  const [note, setNote] = useState('')
  const own = useMemo(() => Object.values(outputs).filter((o) => o.taskId === id), [outputs, id])
  const approvals = useMemo(
    () => Object.values(messages).filter((m): m is Message & { approval: NonNullable<Message['approval']> } => m.kind === 'approval' && !!m.approval && m.approval.state === 'pending' && !!m.taskRefs?.includes(id)),
    [messages, id],
  )
  const line = useTaskLine(task, now)
  const close = () => ui.set({ taskId: null })
  const active = ACTIVE.has(task.status)
  const tone = chipTone(task.status)

  const steer = () => {
    const text = note.trim()
    if (!text) return
    app.runner.startTask(id, text)
    setNote('')
  }

  return (
    <Sheet
      title={
        <span className="detail__title">
          <span className={`glyph glyph--${tone}`}>
            <StatusGlyph tone={tone} size={15} />
          </span>
          {task.title}
        </span>
      }
      onClose={close}
      footer={
        <>
          {task.status === 'saved' && (
            <button className="btn btn--primary" onClick={() => app.runner.startTask(id)}>
              {t('task.start')}
            </button>
          )}
          {active && (
            <button className="btn btn--ghost" onClick={() => app.runner.cancel(id)}>
              {t('task.cancel')}
            </button>
          )}
          {(task.status === 'failed' || task.status === 'cancelled') && (
            <button className="btn btn--primary" onClick={() => app.runner.startTask(id)}>
              {t('task.retry')}
            </button>
          )}
          {!active && (
            <button
              className="btn btn--ghost btn--danger"
              onClick={() => {
                patchTask(id, { deletedAt: Date.now() })
                close()
              }}
            >
              {t('common.delete')}
            </button>
          )}
        </>
      }
    >
      <p className="detail__status">{line}</p>
      {approvals.map((m) => (
        <ApprovalCard key={m.id} message={m} />
      ))}
      <section className="detail__block">
        <h3>{t('task.goal')}</h3>
        <p className="detail__goal">{task.goal}</p>
      </section>
      {task.summary && (
        <section className="detail__block">
          <h3>{t('task.result')}</h3>
          <Markdown text={task.summary} />
        </section>
      )}
      {own.length > 0 && (
        <section className="detail__block">
          <h3>{t('task.outputs')}</h3>
          <div className="list">
            {own.map((o) => (
              <OutputRow key={o.id} output={o} />
            ))}
          </div>
        </section>
      )}
      {task.steps.length > 0 && (
        <section className="detail__block">
          <h3>{t('task.steps', { n: task.steps.length })}</h3>
          <ol className="steps">
            {task.steps.map((s) => (
              <li key={s.id} className={`is-${s.status}`}>
                {activityText(t, s)}
              </li>
            ))}
          </ol>
        </section>
      )}
      <dl className="detail__meta">
        <dt>{t('task.created')}</dt>
        <dd>{stamp(task.createdAt, now, lang, { yesterday: t('time.yesterday') })}</dd>
        {account && (
          <>
            <dt>{t('task.account')}</dt>
            <dd>
              {account.name} · {task.session?.engine === 'cloud' ? t('output.cloud') : t('output.pc')}
            </dd>
          </>
        )}
        {task.costUsd > 0 && (
          <>
            <dt>{t('task.cost')}</dt>
            <dd>{usd(task.costUsd, lang)}</dd>
          </>
        )}
      </dl>
      {task.status !== 'saved' && (
        <div className="steer">
          <textarea
            rows={1}
            value={note}
            placeholder={active ? t('task.steer') : t('task.followUp')}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                steer()
              }
            }}
          />
          <button className="composer__send" disabled={!note.trim()} onClick={steer} aria-label={t('composer.send')}>
            <ArrowUp size={18} strokeWidth={2} />
          </button>
        </div>
      )}
    </Sheet>
  )
}
