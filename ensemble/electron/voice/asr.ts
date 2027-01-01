import { Tensor } from 'onnxruntime-common'
import type { Piece } from '../../src/core/voice/words'
import { BINS, fbank } from './fbank'

const FRAME_MS = 40
const SHORTEST = 1600
const MOST_PER_FRAME = 10
const LOUD = 0.05
const MOST_GAIN = 30
const MARK = /^<.+>$/

type Feeds = Record<string, Tensor>

export interface Net {
  inputNames: readonly string[]
  run(feeds: Feeds): Promise<Feeds>
}

export interface Nets {
  encoder: Net
  decoder: Net
  joiner: Net
}

export function readTokens(text: string): string[] {
  const tokens: string[] = []
  for (const line of text.split('\n')) {
    const cut = line.lastIndexOf(' ')
    if (cut > 0) tokens[Number(line.slice(cut + 1))] = line.slice(0, cut)
  }
  return tokens
}

function lifted(audio: Float32Array): Float32Array {
  const rms = Math.sqrt(audio.reduce((sum, x) => sum + x * x, 0) / audio.length)
  const gain = Math.min(MOST_GAIN, LOUD / rms)
  return gain > 1 ? audio.map((x) => x * gain) : audio
}

function best(values: Float32Array, from: number, to: number): number {
  let top = from
  for (let i = from + 1; i < to; i++) if (values[i] > values[top]) top = i
  return top - from
}

export class Asr {
  constructor(
    private nets: Nets,
    private tokens: string[],
  ) {}

  async hear(audio: Float32Array): Promise<Piece[]> {
    if (audio.length < SHORTEST) return []
    const x = fbank(lifted(audio))
    const length = x.length / BINS
    const { encoder_out: sound } = await this.nets.encoder.run({ x: new Tensor('float32', x, [1, length, BINS]), x_lens: new Tensor('int64', BigInt64Array.of(BigInt(length)), [1]) })
    const [, frames, width] = sound.dims
    const pieces: Piece[] = []
    let said = [0, 0]
    let now = await this.say(said, new Tensor('float32', new Float32Array(1024), [1, 2, 512]))
    for (let frame = 0, here = 0; frame < frames; ) {
      const at = (sound.data as Float32Array).slice(frame * width, (frame + 1) * width)
      const logits = (await this.nets.joiner.run({ encoder_out: new Tensor('float32', at, [1, width]), decoder_out: now.decoder_out })).logits.data as Float32Array
      const token = best(logits, 0, this.tokens.length)
      let skip = logits.length > this.tokens.length ? best(logits, this.tokens.length, logits.length) : 0
      if (token) {
        const text = this.tokens[token]
        if (!MARK.test(text)) pieces.push({ at: frame * FRAME_MS, text: text.replaceAll('▁', ' ') })
        said = [said[1], token]
        now = await this.say(said, now.next_state)
        here++
      }
      if (!skip && (!token || here >= MOST_PER_FRAME)) skip = 1
      if (skip) here = 0
      frame += skip
    }
    return pieces
  }

  private say(said: number[], state: Tensor): Promise<Feeds> {
    const y = new Tensor('int64', BigInt64Array.from(said, BigInt), [1, 2])
    return this.nets.decoder.run(this.nets.decoder.inputNames.includes('state') ? { y, state } : { y })
  }
}
