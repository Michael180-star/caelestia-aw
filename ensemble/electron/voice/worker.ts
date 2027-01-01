import { readFile } from 'node:fs/promises'
import { InferenceSession } from 'onnxruntime-node'
import type { Piece } from '../../src/core/voice/words'
import { readEntry } from './archive'
import { Asr, readTokens, type Net } from './asr'

export type EarPart = 'encoder' | 'decoder' | 'joiner' | 'tokens'
export type EarModel = Record<EarPart, { path: string; inside?: string }>

export interface HearJob {
  id: number
  audio: Float32Array
  model: EarModel
}

export interface HearResult {
  id: number
  pieces?: Piece[]
  error?: string
}

// Ohne „spinning“ schlafen die Fäden zwischen zwei Rechnungen, sonst warten sie mit voller Leistung und brauchen doppelt so viel Strom.
const OPTIONS: InferenceSession.SessionOptions = { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false, extra: { session: { intra_op: { allow_spinning: '0' } } } }

const port = process.parentPort
let now: { key: string; asr: Promise<Asr> } | null = null
let queue: Promise<unknown> = Promise.resolve()

async function load(model: EarModel): Promise<Asr> {
  const [encoder, decoder, joiner, tokens] = await Promise.all([model.encoder, model.decoder, model.joiner, model.tokens].map(({ path, inside }) => (inside ? readEntry(path, inside) : readFile(path))))
  const nets = await Promise.all([encoder, decoder, joiner].map((net) => InferenceSession.create(net, OPTIONS)))
  const [e, d, j] = nets as unknown as Net[]
  return new Asr({ encoder: e, decoder: d, joiner: j }, readTokens(tokens.toString('utf8')))
}

function ear(model: EarModel): Promise<Asr> {
  const key = JSON.stringify(model)
  if (now?.key !== key) {
    const mine = (now = { key, asr: load(model) })
    mine.asr.catch(() => now === mine && (now = null))
  }
  return now!.asr
}

port.on('message', ({ data }) => {
  const { id, audio, model } = data as HearJob
  const reply = (r: HearResult) => port.postMessage(r)
  queue = queue
    .then(async () => (await ear(model)).hear(audio))
    .then(
      (pieces) => reply({ id, pieces }),
      (e: unknown) => reply({ id, error: e instanceof Error ? e.message : String(e) }),
    )
})
