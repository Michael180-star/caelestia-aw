import { useCallback, useEffect, useMemo, useReducer } from 'react'
import { motion } from 'motion/react'
import { Mic, MicOff, X } from 'lucide-react'
import { openJob } from '../../core/actions'
import { isGpt } from '../../core/cloud/chatgpt'
import { store, useEnsemble } from '../../core/store'
import { initVoice, problemOf, voiceReducer, type VoicePhase } from '../../core/voice/reducer'
import { translate, useT } from '../../i18n'
import type { VoiceBridge } from '../../platform/types'
import { useBack } from '../back'
import { Orb, type OrbState } from '../components/Orb'
import { useApp } from '../context'
import { ui, useUi } from '../state'
import { Conversation } from './conversation'
import { useVoiceStatus } from './useVoiceStatus'
import { megabytes, VoiceSetup } from './VoiceSetup'

const ORB: Record<VoicePhase, OrbState> = { listening: 'listening', thinking: 'working', cloud: 'cloud', speaking: 'speaking', idle: 'idle', closed: 'idle' }
const REPLYING = new Set<VoicePhase>(['thinking', 'cloud', 'speaking'])

const tail = (text: string, max = 240) => (text.length <= max ? text : `… ${text.slice(-max).replace(/^\S*\s/, '')}`)

export function VoiceMode({ voice }: { voice: VoiceBridge }) {
  const t = useT()
  const app = useApp()
  const threadId = useUi((s) => s.threadId)
  const handsFree = useEnsemble((s) => s.settings.voiceHandsFree)
  const [state, dispatch] = useReducer(voiceReducer, handsFree, initVoice)
  const [status, prepare] = useVoiceStatus(voice)
  const conversation = useMemo(() => {
    const say = (key: 'voice.replyFailed' | 'voice.waiting') => translate(store.get().settings.language, key)
    return new Conversation(voice, dispatch, () => ({ failed: say('voice.replyFailed'), waiting: say('voice.waiting') }))
  }, [voice])
  const ready = status !== null && (!status.download || status.download.state === 'ready')

  useEffect(() => {
    const off = store.subscribe(() => conversation.schedule())
    return () => {
      off()
      conversation.interrupt()
    }
  }, [conversation])

  useEffect(() => {
    if (state.phase !== 'listening' || !ready) return
    let live = true
    const s = store.get().settings
    voice.listen({ language: s.language, system: s.voiceSystem, onPartial: (text) => live && dispatch({ type: 'partial', text }) }).then(
      (text) => {
        if (!live) return
        const said = text.trim()
        dispatch({ type: 'heard', text: said })
        if (said) conversation.follow(app.runner.send(threadId, said, true))
      },
      (e: unknown) => live && dispatch({ type: 'problem', problem: problemOf(e) }),
    )
    return () => {
      live = false
      voice.stopListening()
    }
  }, [state.phase, ready, voice, conversation, app, threadId])

  const close = useCallback(() => {
    conversation.interrupt()
    dispatch({ type: 'close' })
    ui.set({ voice: false })
  }, [conversation])
  useBack(close)

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [close])

  const tap = () => {
    if (state.phase === 'listening') return voice.stopListening()
    if (REPLYING.has(state.phase)) conversation.interrupt()
    dispatch({ type: 'tap' })
  }

  const phase = state.phase === 'closed' ? 'idle' : state.phase
  const gpt = useEnsemble((s) => Object.values(s.jobs).some((j) => j.threadId === threadId && openJob(j) && !!j.cloud && isGpt(j.cloud.run)))
  const label = state.problem ? t(`voice.${state.problem}`) : phase === 'idle' && state.muted ? t('voice.muted') : t(phase === 'cloud' && gpt ? 'voice.gpt' : `voice.${phase}`)
  const setup = status?.download && status.download.state !== 'ready' ? status.download : null

  return (
    <motion.div className="voice" role="dialog" aria-label={t('composer.voice')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
      <div className="voice__stage">
        {setup ? (
          <VoiceSetup download={setup} text={t('voice.setup', { size: megabytes(setup.size) })} onStart={prepare} />
        ) : (
          <>
            <Orb state={phase === 'idle' && state.muted ? 'paused' : ORB[phase]} size={152} onClick={tap} label={label} />
            <p className="voice__status" aria-live="polite">
              {label}
            </p>
            {state.heard && <p className="voice__heard">{state.heard}</p>}
            {state.said && <p className="voice__said">{tail(state.said)}</p>}
          </>
        )}
      </div>
      <div className="voice__controls">
        <button className={`voice__btn${state.muted ? ' is-off' : ''}`} onClick={() => dispatch({ type: 'mute' })} aria-pressed={state.muted} aria-label={state.muted ? t('voice.unmute') : t('voice.mute')}>
          {state.muted ? <MicOff size={22} strokeWidth={1.7} /> : <Mic size={22} strokeWidth={1.7} />}
        </button>
        <button className="voice__btn" onClick={close} aria-label={t('voice.close')}>
          <X size={22} strokeWidth={1.7} />
        </button>
      </div>
    </motion.div>
  )
}
