import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUp, Camera, ListTodo, Mic, Paperclip, Plus, Repeat } from 'lucide-react'
import { createTask } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useBack } from '../back'
import { useApp } from '../context'
import { Tray } from '../files/Files'
import { useAttach } from '../files/pick'
import { titleFrom } from '../format'
import { VoiceIcon } from '../icons'
import { BLANK, CHAT, ui, useDraft, useUi } from '../state'
import { useVoiceStatus } from '../voice/useVoiceStatus'

export function Composer() {
  const t = useT()
  const app = useApp()
  const { text: draft, files, loading } = useDraft(CHAT)
  const attach = useAttach(CHAT)
  const focus = useUi((s) => s.focus)
  const threadId = useUi((s) => s.threadId)
  const listening = useUi((s) => s.listening)
  const language = useEnsemble((s) => s.settings.language)
  const fast = useEnsemble((s) => s.settings.voiceFast)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const dictation = useRef(0)
  const [menu, setMenu] = useState(false)
  const voice = app.platform.voice
  const [status] = useVoiceStatus(voice)
  const canDictate = !!status?.listen
  const canTalk = !!status && (status.listen || !!status.download)
  const text = draft.trim()
  const busy = loading.length > 0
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

  const send = () => {
    if (!full || busy) return
    if (listening) {
      dictation.current++
      voice?.stopListening()
      ui.set({ listening: false })
    }
    app.runner.send(threadId, text, false, files)
    ui.edit(CHAT, BLANK)
  }

  const asTask = () => {
    setMenu(false)
    if (text) {
      app.runner.startTask(createTask({ title: titleFrom(text), goal: text, threadId, files }).id)
      ui.set({ tab: 'tasks' })
    } else ui.openTask({ files })
    ui.edit(CHAT, BLANK)
  }

  const add = (pick: () => void) => {
    setMenu(false)
    pick()
  }

  const openRoutines = () => {
    setMenu(false)
    ui.set({ screen: 'routines' })
  }

  const listen = async () => {
    if (!voice) return
    if (listening) return voice.stopListening()
    const id = ++dictation.current
    const before = draft ? `${draft} ` : ''
    const mine = () => id === dictation.current
    ui.set({ listening: true })
    try {
      const heard = await voice.listen({ language, fast, onPartial: (part) => mine() && ui.edit(CHAT, { text: before + part }) })
      if (heard && mine()) ui.edit(CHAT, { text: before + heard })
    } catch (e) {
      if (e instanceof Error && e.message === 'denied') ui.toast(t('voice.denied'))
    } finally {
      if (mine()) ui.set({ listening: false })
    }
  }

  const round = full ? send : listening ? () => voice?.stopListening() : canTalk ? () => ui.set({ voice: true }) : () => input.current?.focus()

  return (
    <div className="composer" ref={root}>
      <Tray target={CHAT} />
      <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-label={t('composer.more')} aria-expanded={menu}>
        <Plus size={22} strokeWidth={1.6} />
      </button>
      <textarea
        ref={input}
        rows={1}
        value={draft}
        placeholder={listening ? t('composer.listening') : t('composer.placeholder')}
        enterKeyHint="send"
        onChange={(e) => ui.edit(CHAT, { text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
      />
      {canDictate && (
        <button className={`icon-btn${listening ? ' is-listening' : ''}`} onClick={() => void listen()} aria-label={t('composer.dictate')} aria-pressed={listening}>
          <Mic size={21} strokeWidth={1.6} />
        </button>
      )}
      <button className={`composer__send${listening ? ' is-listening' : ''}`} onClick={round} disabled={busy} aria-label={full ? t('composer.send') : listening ? t('composer.dictate') : canTalk ? t('composer.voice') : t('composer.send')}>
        {full || listening || !canTalk ? <ArrowUp size={18} strokeWidth={2} /> : <VoiceIcon size={20} />}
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
