import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import { clean } from './clean'

const RATE = 16000

interface Loaded {
  model: string
  asr: Promise<AutomaticSpeechRecognitionPipeline>
}

export class Whisper {
  private loaded: Loaded | null = null

  async transcribe(dir: string, audio: Float32Array, model: string, language: string): Promise<string> {
    const asr = await this.load(dir, model)
    if (!audio.length) return ''
    const long = audio.length > 30 * RATE ? { chunk_length_s: 30, stride_length_s: 5 } : {}
    const out = await asr(audio, { language: language === 'en' ? 'english' : 'german', task: 'transcribe', ...long })
    return clean((Array.isArray(out) ? out : [out]).map((o) => o.text).join(' '))
  }

  private load(dir: string, model: string): Promise<AutomaticSpeechRecognitionPipeline> {
    if (this.loaded?.model === model) return this.loaded.asr
    env.localModelPath = dir
    env.allowLocalModels = true
    env.allowRemoteModels = false
    const old = this.loaded
    const entry: Loaded = { model, asr: pipeline('automatic-speech-recognition', model, { dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' }, device: 'cpu' }) }
    this.loaded = entry
    entry.asr.catch(() => this.loaded === entry && (this.loaded = null))
    void old?.asr.then((p) => p.dispose(), () => undefined)
    return entry.asr
  }
}
