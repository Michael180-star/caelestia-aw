import { useMemo } from 'react'
import { ArrowUp, Camera, Paperclip } from 'lucide-react'
import type { Attachment, Message, Task } from '../../core/types'
import { patchTask } from '../../core/actions'
import { onTask } from '../../core/spend'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { ApprovalCard } from '../chat/ApprovalCard'
import { activityText, stepCount } from '../chat/activity'
import { Markdown } from '../chat/Markdown'
import { chipTone, StatusGlyph } from '../chat/TaskChip'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { Files, Tray } from '../files/Files'
import { useAttach } from '../files/pick'
import { amount, stamp, usd } from '../format'
import { useNow } from '../hooks'
import { OutputRow } from '../make/OutputRow'
import { BLANK, ui, useDraft } from '../state'
import { useTaskLine } from './useTaskLine'

const ACTIVE = new Set(['running', 'queued', 'waiting', 'needs-you'])
const NO_FILES: Attachment[] = []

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
  const { text: note, files, loading } = useDraft(id)
  const attach = useAttach(id)
  const tokens = useEnsemble((s) => onTask(s.spent, id))
  const own = useMemo(() => Object.values(outputs).filter((o) => o.taskId === id), [outputs, id])
  const approvals = useMemo(
    () => Object.values(messages).filter((m): m is Message & { approval: NonNullable<Message['approval']> } => m.kind === 'approval' && !!m.approval && m.approval.state === 'pending' && !!m.taskRefs?.includes(id)),
    [messages, id],
  )
  const line = useTaskLine(task, now)
  const close = () => ui.set({ taskId: null })
  const active = ACTIVE.has(task.status)
  const tone = chipTone(task.status)

  const busy = loading.length > 0
  const added = !!note.trim() || files.length > 0

  const start = () => {
    app.runner.startTask(id, note.trim(), files)
    ui.edit(id, BLANK)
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
            <button className="btn btn--primary" onClick={start} disabled={busy}>
              {t('task.start')}
            </button>
          )}
          {active && (
            <button className="btn btn--ghost" onClick={() => app.runner.cancel(id)}>
              {t('task.cancel')}
            </button>
          )}
          {(task.status === 'failed' || task.status === 'cancelled') && (
            <button className="btn btn--primary" onClick={start} disabled={busy}>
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
        <Files files={task.files ?? NO_FILES} />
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
          <h3>{stepCount(t, task.steps.length)}</h3>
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
        {tokens > 0 && (
          <>
            <dt>{t('screen.usage')}</dt>
            <dd>{t('usage.tokens', { n: amount(tokens, lang) })}</dd>
          </>
        )}
        {task.costUsd > 0 && (
          <>
            <dt>{t('task.cost')}</dt>
            <dd>{usd(task.costUsd, lang)}</dd>
          </>
        )}
      </dl>
      <div className="steer">
        <Tray target={id} />
        <textarea
          rows={1}
          value={note}
          placeholder={active ? t('task.steer') : task.status === 'saved' ? t('task.addTo') : t('task.followUp')}
          onChange={(e) => ui.edit(id, { text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (added && !busy) start()
            }
          }}
        />
        <button className="icon-btn" onClick={attach.files} aria-label={t('files.attach')} title={t('files.attach')}>
          <Paperclip size={19} strokeWidth={1.6} />
        </button>
        {attach.photo && (
          <button className="icon-btn" onClick={attach.photo} aria-label={t('files.photo')} title={t('files.photo')}>
            <Camera size={20} strokeWidth={1.6} />
          </button>
        )}
        <button className="composer__send" disabled={!added || busy} onClick={start} aria-label={t('composer.send')}>
          <ArrowUp size={18} strokeWidth={2} />
        </button>
      </div>
    </Sheet>
  )
}
