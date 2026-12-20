import { PauseDetector } from '../../core/voice/pause'

const RATE = 16000
const FRAME_MS = 50
const OPTIONS = { frameMs: FRAME_MS, startMs: 150, silenceMs: 1100, waitMs: 8000, maxMs: 60_000 }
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

async function microphone(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    throw new Error(e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'unavailable')
  }
}

export function record(): Recording {
  let end = () => {}
  let stopped = false
  const done = (async () => {
    const stream = await microphone()
    const ctx = new AudioContext({ sampleRate: RATE })
    const detector = new PauseDetector(OPTIONS)
    const frames: Float32Array[] = []
    try {
      await ctx.audioWorklet.addModule(new URL('voice/capture.js', document.baseURI).href)
      await ctx.resume()
      const source = ctx.createMediaStreamSource(stream)
      const node = new AudioWorkletNode(ctx, 'ensemble-capture')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => !frames.length && reject(new Error('unavailable')), NO_SIGNAL_MS)
        end = () => {
          clearTimeout(timer)
          resolve()
        }
        if (stopped) return end()
        node.port.onmessage = (e: MessageEvent<Float32Array>) => {
          frames.push(e.data)
          const state = detector.push(rms(e.data))
          if (state === 'done' || state === 'nothing') end()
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
    return speechOf(frames, detector)
  })()
  return {
    done,
    stop: () => {
      stopped = true
      end()
    },
  }
}
