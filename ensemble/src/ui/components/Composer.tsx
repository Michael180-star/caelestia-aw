import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUp, Camera, ListTodo, Paperclip, Plus, Repeat } from 'lucide-react'
import { createTask } from '../../core/actions'
import type { Attachment } from '../../core/types'
import { useT } from '../../i18n'
import { useBack } from '../back'
import { useApp } from '../context'
import { Tray } from '../files/Files'
import { useAttach } from '../files/pick'
import { titleFrom } from '../format'
import { SpinnerIcon, VoiceIcon } from '../icons'
import { BLANK, CHAT, ui, useDraft, useUi } from '../state'
import { DictateButton, DictateState } from '../voice/Dictate'
import { finishDictation } from '../voice/dictate'

export function Composer() {
  const t = useT()
  const app = useApp()
  const { text: draft, files, loading } = useDraft(CHAT)
  const attach = useAttach(CHAT)
  const focus = useUi((s) => s.focus)
  const threadId = useUi((s) => s.threadId)
  const dictating = useUi((s) => s.dictation?.key === CHAT)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [menu, setMenu] = useState(false)
  const [sending, setSending] = useState(false)
  const voice = app.platform.voice
  const text = draft.trim()
  const busy = loading.length > 0 || sending
  const full = !!text || !!files.length || busy
  useBack(menu ? () => setMenu(false) : null)

  useEffect(() => {
    if (focus) input.current?.focus()
  }, [focus])

  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])

  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [draft])

  const take = async (use: (text: string, files: Attachment[]) => void) => {
    if (dictating) {
      setSending(true)
      await finishDictation(voice)
      setSending(false)
    }
    const now = ui.draft(CHAT)
    ui.edit(CHAT, BLANK)
    use(now.text.trim(), now.files)
  }

  const send = () => {
    if (full && !busy) void take((said, attached) => app.runner.send(threadId, said, false, attached))
  }

  const asTask = () => {
    setMenu(false)
    void take((goal, attached) => {
      if (!goal) return ui.openTask({ files: attached })
      app.runner.startTask(createTask({ title: titleFrom(goal), goal, threadId, files: attached }).id)
      ui.set({ tab: 'tasks' })
    })
  }

  const add = (pick: () => void) => {
    setMenu(false)
    pick()
  }

  const openRoutines = () => {
    setMenu(false)
    ui.set({ screen: 'routines' })
  }

  const round = full ? send : voice ? () => ui.set({ voice: true }) : () => input.current?.focus()

  return (
    <div className="composer" ref={root}>
      <DictateState target={CHAT} />
      <Tray target={CHAT} />
      <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-label={t('composer.more')} aria-expanded={menu}>
        <Plus size={22} strokeWidth={1.6} />
      </button>
      <textarea
        ref={input}
        rows={1}
        value={draft}
        placeholder={dictating ? '' : t('composer.placeholder')}
        readOnly={sending}
        enterKeyHint="send"
        onChange={(e) => ui.edit(CHAT, { text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
      />
      <DictateButton target={CHAT} />
      <button className="composer__send" onClick={round} disabled={busy} aria-label={full || !voice ? t('composer.send') : t('composer.voice')}>
        {sending ? <SpinnerIcon size={18} className="spin" /> : full || !voice ? <ArrowUp size={18} strokeWidth={2} /> : <VoiceIcon size={20} />}
      </button>
      <AnimatePresence>
        {menu && (
          <motion.div className="popover composer__menu" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.14 }}>
            <button onClick={() => add(attach.files)}>
              <Paperclip size={18} /> {t('files.attach')}
            </button>
            {attach.photo && (
              <button onClick={() => add(attach.photo!)}>
                <Camera size={18} /> {t('files.photo')}
              </button>
            )}
            <button onClick={asTask} disabled={busy}>
              <ListTodo size={18} /> {text ? t('composer.asTask') : t('composer.newTask')}
            </button>
            <button onClick={openRoutines}>
              <Repeat size={18} /> {t('composer.routine')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
