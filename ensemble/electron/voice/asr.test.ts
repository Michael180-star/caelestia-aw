import { Tensor } from 'onnxruntime-common'
import { describe, expect, it } from 'vitest'
import { Asr, readTokens, type Net } from './asr'

const TOKENS = ['<blk>', '<sos/eos>', '<unk>', '<reserved23>', ',', '▁Hallo', '▁du', 'da']
const [COMMA, HELLO, YOU, UNKNOWN, RESERVED] = [4, 5, 6, 2, 3]

interface Said {
  token: number
  skip: number
}

function model(frames: number, say: (frame: number) => Said, plain = false) {
  const fed: { x: Tensor; y: number[][]; states: number[] } = { x: null as unknown as Tensor, y: [], states: [] }
  const net = (run: (feeds: Record<string, Tensor>) => Record<string, Tensor>, inputNames: string[] = []): Net => ({ inputNames, run: async (feeds) => run(feeds as Record<string, Tensor>) })
  const encoder = net(({ x }) => {
    fed.x = x
    return { encoder_out: new Tensor('float32', Float32Array.from({ length: frames * 2 }, (_, i) => i >> 1), [1, frames, 2]) }
  })
  const decoder = net(
    ({ y, ...rest }): Record<string, Tensor> => {
      fed.y.push(Array.from(y.data as BigInt64Array, Number))
      const decoder_out = new Tensor('float32', Float32Array.of(7, 7), [1, 2])
      expect(Object.keys(rest)).toEqual(plain ? [] : ['state'])
      if (plain) return { decoder_out }
      fed.states.push((rest.state.data as Float32Array)[0])
      return { decoder_out, next_state: new Tensor('float32', new Float32Array(1024).fill(fed.states.length), [1, 2, 512]) }
    },
    plain ? ['y'] : ['y', 'state'],
  )
  const joiner = net(({ encoder_out, decoder_out }) => {
    expect(decoder_out.data).toHaveLength(2)
    const { token, skip } = say((encoder_out.data as Float32Array)[0])
    const logits = new Float32Array(TOKENS.length + (plain ? 0 : 5)).fill(-3)
    logits[token] = 1
    if (!plain) logits[TOKENS.length + skip] = 0
    return { logits: new Tensor('float32', logits, [1, logits.length]) }
  })
  return { asr: new Asr({ encoder, decoder, joiner }, TOKENS), fed }
}

const sound = (gain = 0.2, seconds = 1) => Float32Array.from({ length: 16000 * seconds }, (_, i) => gain * Math.sin(i / 5))
const script = (said: Record<number, Said>) => (frame: number) => said[frame] ?? { token: 0, skip: 0 }

describe('speech recognition', () => {
  it('turns what the model says into pieces with their time', async () => {
    const { asr } = model(12, script({ 1: { token: HELLO, skip: 2 }, 3: { token: COMMA, skip: 1 }, 4: { token: YOU, skip: 4 }, 8: { token: UNKNOWN, skip: 1 }, 9: { token: RESERVED, skip: 1 } }))
    expect(await asr.hear(sound())).toEqual([{ at: 40, text: ' Hallo' }, { at: 120, text: ',' }, { at: 160, text: ' du' }])
  })

  it('tells the model what it said before, but not about silence', async () => {
    const { asr, fed } = model(6, script({ 1: { token: HELLO, skip: 1 }, 4: { token: COMMA, skip: 1 } }))
    await asr.hear(sound())
    expect(fed.y).toEqual([[0, 0], [0, HELLO], [HELLO, COMMA]])
    expect(fed.states).toEqual([0, 1, 2])
  })

  it('also understands a model that neither remembers nor skips', async () => {
    let calls = 0
    const { asr, fed } = model(3, (frame) => ({ token: frame === 1 ? [HELLO, YOU, 0][calls++] : 0, skip: 0 }), true)
    expect(await asr.hear(sound())).toEqual([{ at: 40, text: ' Hallo' }, { at: 40, text: ' du' }])
    expect(fed.y).toEqual([[0, 0], [0, HELLO], [HELLO, YOU]])
  })

  it('never hangs on one spot', async () => {
    const { asr } = model(3, () => ({ token: YOU, skip: 0 }))
    expect(await asr.hear(sound())).toHaveLength(30)
  })

  it('lifts a quiet voice and leaves a loud one alone', async () => {
    const { asr, fed } = model(1, script({}))
    const heard = async (gain: number) => {
      await asr.hear(sound(gain))
      return (fed.x.data as Float32Array).reduce((a, b) => Math.max(a, b), -99)
    }
    const loud = await heard(0.2)
    expect(loud - (await heard(0.1))).toBeCloseTo(Math.log(4), 1)
    expect(Math.abs((await heard(0.02)) - (await heard(0.005)))).toBeLessThan(0.1)
    expect(loud - (await heard(0.00001))).toBeGreaterThan(5)
  })

  it('hears nothing where there is hardly any sound', async () => {
    const { asr, fed } = model(1, () => ({ token: YOU, skip: 1 }))
    expect(await asr.hear(new Float32Array(0))).toEqual([])
    expect(await asr.hear(new Float32Array(1000))).toEqual([])
    expect(fed.x).toBeNull()
  })

  it('reads the list of pieces', () => {
    expect(readTokens('<blk> 0\n▁ 2\n▁Ja 1\n')).toEqual(['<blk>', '▁Ja', '▁'])
  })
})
