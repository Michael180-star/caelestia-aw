import { useCallback, useEffect, useMemo, useState } from 'react'
import { useEnsemble } from '../../core/store'
import type { VoiceBridge, VoiceStatus } from '../../platform/types'

const NONE: VoiceStatus = { listen: false, speak: false, voices: [] }

export function useVoiceStatus(voice: VoiceBridge | undefined) {
  const language = useEnsemble((s) => s.settings.language)
  const name = useEnsemble((s) => s.settings.voiceName)
  const fast = useEnsemble((s) => s.settings.voiceFast)
  const want = useMemo(() => ({ language, voice: name, fast }), [language, name, fast])
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  useEffect(() => {
    if (!voice) return
    let live = true
    voice.status(want).then(
      (s) => live && setStatus(s),
      () => live && setStatus(NONE),
    )
    const off = voice.onStatus?.((s) => live && setStatus(s))
    return () => {
      live = false
      off?.()
    }
  }, [voice, want])
  const prepare = useCallback(() => void voice?.prepare(want).then(setStatus, () => undefined), [voice, want])
  return [status, prepare] as const
}
