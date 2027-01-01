const RATE = 16000
const WINDOW = 400
const SHIFT = 160
const SIZE = 512
const FLOOR = Math.log(2 ** -23)
export const BINS = 80

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700)

const povey = Float64Array.from({ length: WINDOW }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1))) ** 0.85)
const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE))
const sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE))
const swapped = Uint16Array.from({ length: SIZE }, (_, i) => parseInt(i.toString(2).padStart(9, '0').split('').reverse().join(''), 2))

const LOW = mel(20)
const STEP = (mel(RATE / 2 - 400) - LOW) / (BINS + 1)
const filters = Array.from({ length: BINS }, (_, bin) => {
  const weight = (i: number) => 1 - Math.abs(mel((i * RATE) / SIZE) - LOW - (bin + 1) * STEP) / STEP
  const bands = Array.from({ length: SIZE / 2 }, (_, i) => i).filter((i) => weight(i) > 0)
  return { from: bands[0], weights: Float64Array.from(bands, weight) }
})

function transform(re: Float64Array, im: Float64Array): void {
  for (let half = 1; half < SIZE; half *= 2) {
    const stride = SIZE / 2 / half
    for (let start = 0; start < SIZE; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const a = start + k
        const b = a + half
        const c = cos[k * stride]
        const s = sin[k * stride]
        const x = re[b] * c - im[b] * s
        const y = re[b] * s + im[b] * c
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
}

export function fbank(audio: Float32Array): Float32Array {
  const n = audio.length
  const frames = Math.floor((n + SHIFT / 2) / SHIFT)
  const out = new Float32Array(frames * BINS)
  const frame = new Float64Array(WINDOW)
  const re = new Float64Array(SIZE)
  const im = new Float64Array(SIZE)
  const power = new Float64Array(SIZE / 2)
  for (let f = 0; f < frames; f++) {
    const start = f * SHIFT + SHIFT / 2 - WINDOW / 2
    let mean = 0
    for (let i = 0; i < WINDOW; i++) {
      let at = start + i
      while (at < 0 || at >= n) at = at < 0 ? -at - 1 : 2 * n - 1 - at
      mean += (frame[i] = audio[at]) / WINDOW
    }
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < WINDOW; i++) re[swapped[i]] = (frame[i] - mean - 0.97 * (frame[Math.max(0, i - 1)] - mean)) * povey[i]
    transform(re, im)
    for (let i = 0; i < SIZE / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i]
    for (let b = 0; b < BINS; b++) {
      const { from, weights } = filters[b]
      let sum = 0
      for (let i = 0; i < weights.length; i++) sum += weights[i] * power[from + i]
      out[f * BINS + b] = Math.max(FLOOR, Math.log(sum))
    }
  }
  return out
}
