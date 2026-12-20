import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { readWav, type Speech } from './wav'

const TIMEOUT = 30_000

type Proc = ChildProcessByStdio<Writable, Readable, null>

interface Waiter {
  proc: Proc
  line(text: string): void
  fail(e: Error): void
}

export class Piper {
  private proc: Proc | null = null
  private key = ''
  private waiter: Waiter | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private n = 0

  constructor(
    private bin: string,
    private tmp: string,
  ) {}

  speak(model: string, lengthScale: number, text: string): Promise<Speech> {
    const run = this.queue.then(() => this.say(model, lengthScale, text))
    this.queue = run.catch(() => undefined)
    return run
  }

  stop(): void {
    this.proc?.kill()
    this.proc = null
  }

  private start(model: string, lengthScale: number) {
    const key = `${model}|${lengthScale}`
    if (this.proc && this.key === key) return this.proc
    this.stop()
    const proc = spawn(this.bin, ['--model', model, '--json-input', '--length_scale', lengthScale.toFixed(3)], { stdio: ['pipe', 'pipe', 'ignore'] })
    const gone = (e?: Error) => {
      if (this.proc === proc) this.proc = null
      if (this.waiter?.proc === proc) this.waiter.fail(e ?? new Error('Piper beendet'))
    }
    proc.on('error', gone)
    proc.on('exit', () => gone())
    proc.stdin.on('error', () => undefined)
    createInterface({ input: proc.stdout }).on('line', (line) => this.waiter?.line(line))
    this.proc = proc
    this.key = key
    return proc
  }

  private async say(model: string, lengthScale: number, text: string): Promise<Speech> {
    const proc = this.start(model, lengthScale)
    const file = join(this.tmp, `ensemble-piper-${process.pid}-${++this.n}.wav`)
    try {
      await new Promise<void>((resolve, reject) => {
        const settle = (e?: Error) => {
          clearTimeout(timer)
          this.waiter = null
          if (e) reject(e)
          else resolve()
        }
        const timer = setTimeout(() => {
          settle(new Error('Piper antwortet nicht'))
          this.stop()
        }, TIMEOUT)
        this.waiter = { proc, line: (line) => line.trim() === file && settle(), fail: settle }
        proc.stdin.write(`${JSON.stringify({ text, output_file: file })}\n`)
      })
      return readWav(await readFile(file))
    } finally {
      await rm(file, { force: true })
    }
  }
}
