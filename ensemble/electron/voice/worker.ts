import { Whisper } from './whisper'

export interface TranscribeJob {
  id: number
  dir: string
  audio: Float32Array
  model: string
  language: string
}

export interface TranscribeResult {
  id: number
  text?: string
  error?: string
}

const whisper = new Whisper()
const port = process.parentPort

port.on('message', ({ data }) => {
  const { id, dir, audio, model, language } = data as TranscribeJob
  const reply = (r: TranscribeResult) => port.postMessage(r)
  whisper.transcribe(dir, audio, model, language).then(
    (text) => reply({ id, text }),
    (e: unknown) => reply({ id, error: e instanceof Error ? e.message : String(e) }),
  )
})
