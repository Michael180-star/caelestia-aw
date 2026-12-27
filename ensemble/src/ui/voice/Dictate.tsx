import { useCallback, useEffect } from 'react'
import { Mic, Square } from 'lucide-react'
import { useT } from '../../i18n'
import type { VoiceBridge } from '../../platform/types'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { SpinnerIcon } from '../icons'
import { ui, useUi } from '../state'
import { dictate, finishDictation } from './dictate'
import { useVoiceStatus } from './useVoiceStatus'
import { megabytes, VoiceSetup } from './VoiceSetup'

const useNow = (target: string) => useUi((s) => (s.dictation?.key === target ? s.dictation : null))

function useDictate(voice: VoiceBridge | undefined) {
  const t = useT()
  return useCallback(
    async (target: string) => {
      const problem = voice && (await dictate(voice, target))
      if (problem) ui.toast(t(`voice.${problem}`), 6000)
    },
    [voice, t],
  )
}

export function DictateButton({ target }: { target: string }) {
  const t = useT()
  const { voice } = useApp().platform
  const now = useNow(target)
  const start = useDictate(voice)
  useEffect(() => () => void finishDictation(voice, target), [voice, target])
  if (!voice) return null
  const label = now?.mic ? t('composer.dictateStop') : t('composer.dictate')
  return (
    <button type="button" className={`icon-btn dictate${now?.mic ? ' is-listening' : ''}`} onClick={() => void start(target)} disabled={!!now && !now.mic && now.writing} aria-label={label} title={label} aria-pressed={!!now}>
      {now?.mic ? <Square size={13} fill="currentColor" strokeWidth={0} /> : now ? <SpinnerIcon size={20} className="spin" /> : <Mic size={21} strokeWidth={1.6} />}
    </button>
  )
}

export function DictateState({ target }: { target: string }) {
  const t = useT()
  const now = useNow(target)
  if (!now) return null
  return (
    <p className={`dictate__state${now.mic ? ' is-on' : ''}`} aria-live="polite">
      {now.mic ? t(now.writing ? 'composer.listeningWriting' : 'composer.listening') : t(now.writing ? 'composer.writing' : 'voice.thinking')}
    </p>
  )
}

export function DictateSetup({ voice, target }: { voice: VoiceBridge; target: string }) {
  const t = useT()
  const [status, prepare] = useVoiceStatus(voice)
  const start = useDictate(voice)
  const ready = !!status?.listen
  useEffect(() => {
    if (ready && document.hasFocus()) void start(target)
  }, [ready, start, target])
  return (
    <Sheet title={t('composer.dictate')} onClose={() => ui.set({ dictateSetup: null })}>
      {ready ? (
        <div className="voice__setup">
          <p>{t('voice.ready')}</p>
          <button className="btn btn--primary" onClick={() => void start(target)}>
            {t('composer.dictate')}
          </button>
        </div>
      ) : (
        status?.download && <VoiceSetup download={status.download} text={t('voice.setupDictate', { size: megabytes(status.download.size) })} onStart={prepare} />
      )}
    </Sheet>
  )
}
