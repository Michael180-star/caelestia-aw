import { useEffect, useState } from 'react'
import type { VoiceBridge, VoiceStatus } from '../../platform/types'

const NONE: VoiceStatus = { listen: false, speak: false, voices: [] }

export function useVoiceStatus(voice: VoiceBridge | undefined) {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  useEffect(() => {
    if (!voice) return
    let live = true
    voice.status().then(
      (s) => live && setStatus(s),
      () => live && setStatus(NONE),
    )
    const off = voice.onStatus?.(setStatus)
    return () => {
      live = false
      off?.()
    }
  }, [voice])
  return [status, setStatus] as const
}
