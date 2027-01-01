import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronLeft, Mic } from 'lucide-react'
import { MAIN_THREAD } from '../../core/defaults'
import type { Message } from '../../core/types'
import { onJob } from '../../core/spend'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Files } from '../files/Files'
import { useNow } from '../hooks'
import { CheckIcon } from '../icons'
import { Typed } from '../math/Rich'
import { stamp } from '../format'
import { ui, useUi } from '../state'
import { ActivityLine } from './ActivityLine'
import { ApprovalCard } from './ApprovalCard'
import { Markdown } from './Markdown'
import { ErrorNotice, LimitNotice } from './Notices'
import { TaskChip } from './TaskChip'
import { linkTitles } from './titles'

const PAGE = 120
const NO_REFS: string[] = []
const GAP_MS = 45 * 60_000

export function Chat() {
  const t = useT()
  const threadId = useUi((s) => s.threadId)
  const thread = useEnsemble((s) => s.threads[threadId])
  const all = useEnsemble((s) => s.messages)
  const live = useEnsemble((s) => s.live)
  const lang = useEnsemble((s) => s.settings.language)
  const now = useNow(60_000)
  const [shown, setShown] = useState(PAGE)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const gone = threadId !== MAIN_THREAD && (!thread || !!thread.deletedAt)

  const messages = useMemo(
    () =>
      Object.values(all)
        .filter((m) => m.threadId === threadId && !m.deletedAt)
        .sort((a, b) => a.createdAt - b.createdAt),
    [all, threadId],
  )
  const visible = messages.slice(-shown)

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [visible.length, all, live])

  useEffect(() => {
    const el = scroller.current!
    const size = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight
    })
    size.observe(el)
    return () => size.disconnect()
  }, [])

  useLayoutEffect(() => {
    pinned.current = true
    setShown(PAGE)
  }, [threadId])

  useEffect(() => {
    if (gone) ui.set({ threadId: MAIN_THREAD })
  }, [gone])

  return (
    <div
      className="chat"
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      }}
    >
      {threadId !== MAIN_THREAD && (
        <button className="chat__channel" onClick={() => ui.set({ threadId: MAIN_THREAD })}>
          <ChevronLeft size={16} /> <span># {thread?.title}</span>
        </button>
      )}
      {messages.length > shown && (
        <button className="chat__older" onClick={() => setShown((n) => n + PAGE)}>
          {t('chat.older')}
        </button>
      )}
      {!messages.length && <EmptyChat />}
      {visible.map((m, i) => (
        <MessageRow key={m.id} message={m} when={startsGroup(m, visible[i - 1]) ? stamp(m.createdAt, now, lang, { yesterday: t('time.yesterday') }) : null} />
      ))}
    </div>
  )
}

function EmptyChat() {
  const t = useT()
  const name = useEnsemble((s) => s.settings.name)
  const ideas = [t('chat.idea1'), t('chat.idea2'), t('chat.idea3')]
  return (
    <div className="chat__empty">
      <p>{name ? t('chat.helloName', { name }) : t('chat.hello')}</p>
      <div className="chat__ideas">
        {ideas.map((idea) => (
          <button key={idea} onClick={() => ui.compose(idea)}>
            {idea}
          </button>
        ))}
      </div>
    </div>
  )
}

function startsGroup(m: Message, previous?: Message): boolean {
  return !previous || m.createdAt - previous.createdAt > GAP_MS || new Date(m.createdAt).toDateString() !== new Date(previous.createdAt).toDateString()
}

function MessageRow({ message, when }: { message: Message; when: string | null }) {
  return (
    <motion.div className="row" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      {when && <div className="divider">{when}</div>}
      <MessageBody message={message} />
    </motion.div>
  )
}

function MessageBody({ message }: { message: Message }) {
  const t = useT()
  if (message.role === 'user') {
    return (
      <div className="msg msg--user">
        {message.files && <Files files={message.files} />}
        {(message.text || !message.files) && (
          <div className="bubble">
            {message.voice && <Mic size={14} strokeWidth={1.8} className="bubble__voice" aria-label={t('chat.spoken')} />}
            <Typed text={message.text} />
          </div>
        )}
      </div>
    )
  }
  if (message.role === 'event') {
    if (message.kind === 'approval' && message.approval) return <ApprovalCard message={{ ...message, approval: message.approval }} />
    if (message.kind === 'limit') return <LimitNotice message={message} />
    return <ErrorNotice message={message} />
  }
  return <AssistantMessage message={message} />
}

function AssistantMessage({ message }: { message: Message }) {
  const t = useT()
  const tasks = useEnsemble((s) => s.tasks)
  const sets = useEnsemble((s) => s.sets)
  const live = useEnsemble((s) => (message.pending && message.jobId ? s.live[message.jobId] : undefined))
  const gpt = useEnsemble((s) => s.accounts.some((a) => a.id === message.accountId && a.kind === 'chatgpt'))
  const typing = useEnsemble((s) => message.pending === true && (!message.jobId || s.jobs[message.jobId]?.state !== 'waiting'))
  const tokens = useEnsemble((s) => onJob(s.spent, message.jobId))
  const refs = message.taskRefs ?? NO_REFS
  const raw = live?.text ? (message.text ? `${message.text}\n\n${live.text}` : live.text) : message.text
  const { text, linked } = useMemo(() => linkTitles(raw, refs, tasks, sets), [raw, refs, tasks, sets])
  const extra = refs.filter((id) => !linked.has(id) && tasks[id])
  const label = message.kind === 'brief' ? t('routine.brief') : message.kind === 'checkin' ? t('routine.checkin') : null
  if (!text && !typing && !message.activity?.length && !label) return null
  return (
    <div className={`msg msg--assistant${label ? ' msg--labelled' : ''}`}>
      {label && (
        <div className="msg__label">
          <span className="msg__connector" />
          <span className="msg__check">
            <CheckIcon size={12} />
          </span>
          {label}
        </div>
      )}
      {gpt && <div className="msg__author">{t('accounts.chatgpt')}</div>}
      {(message.activity?.length || live?.activity) && <ActivityLine steps={message.activity ?? []} live={message.pending ? live?.activity : null} tokens={tokens} />}
      {(text || typing) && (
        <div className={`bubble${message.kind === 'task-update' ? ' bubble--update' : ''}`}>
          {text ? <Markdown text={text} /> : <span className="typing" aria-label={t('chat.typing')}><i /><i /><i /></span>}
          {extra.length > 0 && (
            <div className="bubble__chips">
              {extra.map((id) => (
                <TaskChip key={id} id={id} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
