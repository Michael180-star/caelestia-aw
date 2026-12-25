import { PauseDetector, type PauseOptions } from '../../core/voice/pause'

const RATE = 16000
const FRAME_MS = 50
const OPTIONS = { frameMs: FRAME_MS, startMs: 150, silenceMs: 1100, waitMs: 8000, maxMs: 60_000 }
const DICTATION = { ...OPTIONS, waitMs: 20_000, maxMs: 28_000 }
const BEFORE = 6
const AFTER = 6
const NO_SIGNAL_MS = 3000

export interface Recording {
  done: Promise<Float32Array>
  stop(): void
}

const rms = (frame: Float32Array) => Math.sqrt(frame.reduce((n, x) => n + x * x, 0) / frame.length)

export function speechOf(frames: Float32Array[], d: PauseDetector): Float32Array {
  if (d.speechStart < 0) return new Float32Array(0)
  const from = Math.max(0, d.speechStart - BEFORE)
  const to = frames.length - Math.max(0, d.trailing - AFTER)
  const out = new Float32Array(frames.slice(from, to).reduce((n, f) => n + f.length, 0))
  let at = 0
  for (const f of frames.slice(from, to)) {
    out.set(f, at)
    at += f.length
  }
  return out
}

export class Segmenter {
  private frames: Float32Array[] = []
  private detector: PauseDetector

  constructor(
    options: PauseOptions,
    private onSpeech?: (audio: Float32Array) => void,
  ) {
    this.detector = new PauseDetector(options)
  }

  push(frame: Float32Array): boolean {
    this.frames.push(frame)
    const state = this.detector.push(rms(frame))
    if (state !== 'done' || !this.onSpeech) return state !== 'done' && state !== 'nothing'
    this.onSpeech(this.rest())
    this.frames = []
    this.detector.restart()
    return true
  }

  rest(): Float32Array {
    return speechOf(this.frames, this.detector)
  }
}

async function microphone(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    throw new Error(e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'microphone')
  }
}

export function record(onOpen: () => void, onSpeech?: (audio: Float32Array) => void): Recording {
  let end = () => {}
  let stopped = false
  const done = (async () => {
    const stream = await microphone()
    const ctx = new AudioContext({ sampleRate: RATE })
    const cut = new Segmenter(onSpeech ? DICTATION : OPTIONS, onSpeech)
    let signal = false
    try {
      await ctx.audioWorklet.addModule(new URL('voice/capture.js', document.baseURI).href)
      await ctx.resume()
      const source = ctx.createMediaStreamSource(stream)
      const node = new AudioWorkletNode(ctx, 'ensemble-capture')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => !signal && reject(new Error('microphone')), NO_SIGNAL_MS)
        end = () => {
          clearTimeout(timer)
          resolve()
        }
        if (stopped) return end()
        node.port.onmessage = (e: MessageEvent<Float32Array>) => {
          if (!signal) onOpen()
          signal = true
          if (!cut.push(e.data)) end()
        }
        source.connect(node)
        node.connect(ctx.destination)
      })
      node.port.onmessage = null
      source.disconnect()
    } finally {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
    }
    return cut.rest()
  })()
  return {
    done,
    stop: () => {
      stopped = true
      end()
    },
  }
}
