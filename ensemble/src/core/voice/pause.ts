export interface PauseOptions {
  frameMs: number
  startMs: number
  silenceMs: number
  waitMs: number
  maxMs: number
}

export type PauseState = 'waiting' | 'speaking' | 'done' | 'nothing'

const MIN_LEVEL = 0.01
const RATIO = 3
const HOLD = 0.7
const RISE = 0.01

export class PauseDetector {
  state: PauseState = 'waiting'
  speechStart = -1
  private frames = 0
  private floor = -1
  private run = 0
  private quiet = 0

  constructor(private o: PauseOptions) {}

  get trailing(): number {
    return this.state === 'waiting' ? 0 : this.quiet
  }

  restart(): void {
    const speaking = this.state === 'done' && this.quiet * this.o.frameMs < this.o.silenceMs
    this.state = speaking ? 'speaking' : 'waiting'
    this.speechStart = speaking ? 0 : -1
    this.frames = this.run = this.quiet = 0
  }

  push(rms: number): PauseState {
    if (this.state === 'done' || this.state === 'nothing') return this.state
    if (this.floor < 0) this.floor = rms
    const index = this.frames++
    const loud = rms > Math.max(MIN_LEVEL, this.floor * RATIO) * (this.state === 'speaking' ? HOLD : 1)
    if (!loud) this.floor = rms < this.floor ? rms : this.floor + (rms - this.floor) * RISE
    if (this.state === 'waiting') {
      this.run = loud ? this.run + 1 : 0
      if (this.run * this.o.frameMs >= this.o.startMs) {
        this.state = 'speaking'
        this.speechStart = index - this.run + 1
        this.quiet = 0
      }
    } else {
      this.quiet = loud ? 0 : this.quiet + 1
      if (this.quiet * this.o.frameMs >= this.o.silenceMs) this.state = 'done'
    }
    const elapsed = this.frames * this.o.frameMs
    if (this.state === 'waiting' && elapsed >= this.o.waitMs) this.state = 'nothing'
    else if (this.state === 'speaking' && elapsed >= this.o.maxMs) this.state = 'done'
    return this.state
  }
}
