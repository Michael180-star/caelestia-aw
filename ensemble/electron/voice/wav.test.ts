import { describe, expect, it } from 'vitest'
import { readWav } from './wav'

function chunk(id: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.write(id, 0, 'ascii')
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body, body.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)])
}

function wav(samples: number[], { rate = 22050, channels = 1, bits = 16, extra = [] as Buffer[] } = {}): Buffer {
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0)
  fmt.writeUInt16LE(channels, 2)
  fmt.writeUInt32LE(rate, 4)
  fmt.writeUInt32LE(rate * 2, 8)
  fmt.writeUInt16LE(2, 12)
  fmt.writeUInt16LE(bits, 14)
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((s, i) => data.writeInt16LE(s, i * 2))
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), ...extra, chunk('data', data)])
  const riff = Buffer.alloc(8)
  riff.write('RIFF', 0, 'ascii')
  riff.writeUInt32LE(body.length, 4)
  return Buffer.concat([riff, body])
}

describe('readWav', () => {
  it('reads 16-bit mono PCM and skips other chunks', () => {
    const out = readWav(wav([0, 1000, -32768, 32767], { extra: [chunk('LIST', Buffer.from('odd'))] }))
    expect(out.sampleRate).toBe(22050)
    expect([...out.pcm]).toEqual([0, 1000, -32768, 32767])
  })

  it('refuses what it cannot play', () => {
    expect(() => readWav(Buffer.from('nicht einmal ein Header'))).toThrow('Keine WAV-Datei')
    expect(() => readWav(wav([1, 2], { channels: 2 }))).toThrow('Nur 16-Bit-Mono-PCM')
    expect(() => readWav(wav([1, 2]).subarray(0, 36))).toThrow('WAV ohne Daten')
  })
})
