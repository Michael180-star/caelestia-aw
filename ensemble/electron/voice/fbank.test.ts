import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BINS, fbank } from './fbank'

const [head, ...rows] = readFileSync(new URL('fbank.fixture.txt', import.meta.url), 'utf8').trim().split('\n').map((line) => line.split(' ').map(Number))

// Dasselbe Signal steckt in der Vergleichsrechnung von kaldi-native-fbank, aus der die Zahlen in fbank.fixture.txt stammen.
function chirp(n: number): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0, x = 1; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff
    const t = i / 16000
    out[i] = Math.floor(32768 * (0.3 * Math.sin(2 * Math.PI * (200 + 2000 * t) * t) + 0.05 * (x / 0x7fffffff - 0.5))) / 32768
  }
  return out
}

describe('fbank', () => {
  it('matches the features the model was trained with', () => {
    const [samples, frames] = head
    const f = fbank(chirp(samples))
    expect(f.length).toBe(frames * BINS)
    for (const [frame, ...bins] of rows) bins.forEach((want, b) => expect(Math.abs(f[frame * BINS + b] - want), `frame ${frame} bin ${b}`).toBeLessThan(0.02))
  })

  it('stays finite for silence and for hardly any sound', () => {
    expect(fbank(new Float32Array(800))[0]).toBeCloseTo(-15.9424, 3)
    expect(fbank(new Float32Array(79))).toHaveLength(0)
    expect(fbank(new Float32Array(100)).every(Number.isFinite)).toBe(true)
  })
})
