import { useEffect } from 'react'
import { store, useEnsemble } from '../../core/store'
import { SentenceSplitter } from '../../core/voice/splitter'
import { useApp } from '../context'
import { ui, useUi } from '../state'

export function useReadAloud() {
  const app = useApp()
  const on = useEnsemble((s) => s.settings.voiceReadReplies)
  useEffect(() => {
    const voice = app.platform.voice
    if (!on || !voice) return
    let round = 0
    const hush = () => {
      round++
      voice.stopSpeaking()
    }
    const read = async (text: string) => {
      hush()
      const mine = round
      for (const sentence of new SentenceSplitter().flush(text)) {
        if (mine !== round) return
        const s = store.get().settings
        await voice.speak(sentence, { language: s.language, rate: s.voiceRate, voice: s.voiceName }).catch(() => undefined)
      }
    }
    const offStore = store.subscribe((s, prev) => {
      if (s.messages === prev.messages || ui.get().voice) return
      const thread = ui.get().threadId
      for (const m of Object.values(s.messages)) if (m.role === 'assistant' && !m.pending && m.text && m.threadId === thread && prev.messages[m.id]?.pending) void read(m.text)
    })
    const offUi = useUi.subscribe((u, prev) => u.voice && !prev.voice && hush())
    return () => {
      offStore()
      offUi()
      hush()
    }
  }, [on, app])
}
