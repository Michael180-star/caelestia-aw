import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'

export const speechSupported = Capacitor.getPlatform() === 'android'

export async function dictate(language: string, onText: (text: string) => void, onEnd: () => void): Promise<() => void> {
  if (!(await SpeechRecognition.available()).available) throw new Error('unavailable')
  if ((await SpeechRecognition.requestPermissions()).speechRecognition !== 'granted') throw new Error('denied')
  const partial = await SpeechRecognition.addListener('partialResults', (d) => {
    if (d.matches[0]) onText(d.matches[0])
  })
  const state = await SpeechRecognition.addListener('listeningState', (d) => {
    if (d.status !== 'stopped') return
    void partial.remove()
    void state.remove()
    onEnd()
  })
  await SpeechRecognition.start({ language: language === 'de' ? 'de-DE' : 'en-US', partialResults: true, popup: false })
  return () => void SpeechRecognition.stop()
}
