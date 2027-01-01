import type { Tape } from '../../core/voice/follow'
import type { Piece } from '../../core/voice/words'

const RATE = 16000
const PER_MS = RATE / 1000
const LEVEL = 40 * PER_MS

export class Reel {
  private frames: Float32Array[] = []
  private start = 0
  private end = 0

  push(frame: Float32Array): void {
    this.frames.push(frame)
    this.end += frame.length
  }

  get until(): number {
    return Math.floor(this.end / PER_MS)
  }

  from(ms: number): Float32Array {
    const first = Math.min(this.end, ms * PER_MS)
    while (this.frames.length && this.start + this.frames[0].length <= first) this.start += this.frames.shift()!.length
    const out = new Float32Array(this.end - first)
    let at = this.start - first
    for (const f of this.frames) {
      out.set(at < 0 ? f.subarray(-at) : f, Math.max(0, at))
      at += f.length
    }
    return out
  }
}

export function loudness(audio: Float32Array): number[] {
  return Array.from({ length: Math.ceil(audio.length / LEVEL) }, (_, i) => {
    const part = audio.subarray(i * LEVEL, (i + 1) * LEVEL)
    return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length)
  })
}

export function withSilence(audio: Float32Array): Float32Array {
  const out = new Float32Array(audio.length + RATE / 2)
  out.set(audio)
  return out
}

async function open(reel: Reel): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch((e: unknown) => {
    throw new Error(e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'microphone')
  })
  const ctx = new AudioContext({ sampleRate: RATE })
  const close = () => {
    stream.getTracks().forEach((t) => t.stop())
    if (ctx.state !== 'closed') void ctx.close()
  }
  try {
    await ctx.audioWorklet.addModule(new URL('voice/capture.js', document.baseURI).href)
    await ctx.resume()
    const node = new AudioWorkletNode(ctx, 'ensemble-capture')
    node.port.onmessage = (e: MessageEvent<Float32Array>) => reel.push(e.data)
    ctx.createMediaStreamSource(stream).connect(node)
    node.connect(ctx.destination)
    return close
  } catch (e) {
    close()
    throw e
  }
}

export function microphone(hear: (audio: Float32Array) => Promise<Piece[]>, onOpen: () => void): Tape {
  const reel = new Reel()
  const mic = open(reel)
  mic.then(onOpen, () => undefined)
  return {
    async hear(from, last) {
      await mic
      const audio = reel.from(from)
      const until = reel.until
      return { until, loud: loudness(audio), pieces: await hear(last ? withSilence(audio) : audio) }
    },
    halt: async () => (await mic)(),
    close: () => void mic.then((close) => close(), () => undefined),
  }
}
