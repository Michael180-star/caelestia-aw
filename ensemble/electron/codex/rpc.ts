import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'

export interface RpcProcess {
  stdin: Writable
  stdout: Readable
  on(event: 'exit', cb: (code: number | null) => void): unknown
  on(event: 'error', cb: (e: Error) => void): unknown
  kill(): unknown
}

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
  }
}

interface Message {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message?: string }
}

type Handler = (params: never) => unknown

const ENDED = 'ChatGPT wurde beendet.'

export class Rpc {
  closed = false
  private n = 0
  private pending = new Map<number | string, { resolve(v: unknown): void; reject(e: Error): void }>()
  private listeners = new Map<string, Set<(params: never) => void>>()
  private handlers = new Map<string, Handler>()

  constructor(
    private proc: RpcProcess,
    private onEnd: () => void = () => undefined,
  ) {
    createInterface({ input: proc.stdout }).on('line', (line) => this.receive(line))
    proc.stdin.on('error', () => undefined)
    proc.on('exit', () => this.end())
    proc.on('error', () => this.end())
  }

  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.closed) return Promise.reject(new Error(ENDED))
    const id = ++this.n
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.send({ id, method, params })
    })
  }

  notify(method: string, params?: unknown): void {
    if (!this.closed) this.send({ method, params })
  }

  on<P>(method: string, cb: (params: P) => void): () => void {
    const set = this.listeners.get(method) ?? new Set()
    set.add(cb as (params: never) => void)
    this.listeners.set(method, set)
    return () => set.delete(cb as (params: never) => void)
  }

  handle<P>(method: string, handler: (params: P) => unknown): void {
    this.handlers.set(method, handler as Handler)
  }

  kill(): void {
    this.proc.kill()
    this.end()
  }

  private send(msg: Message) {
    this.proc.stdin.write(`${JSON.stringify(msg)}\n`)
  }

  private receive(line: string) {
    let msg: Message
    try {
      msg = JSON.parse(line) as Message
    } catch {
      return
    }
    if (msg.method === undefined) {
      const waiter = msg.id === undefined ? undefined : this.pending.get(msg.id)
      if (!waiter) return
      this.pending.delete(msg.id!)
      if (msg.error) waiter.reject(new RpcError(msg.error.message ?? 'Fehler', msg.error.code ?? 0))
      else waiter.resolve(msg.result)
      return
    }
    if (msg.id === undefined) {
      for (const cb of this.listeners.get(msg.method) ?? []) cb(msg.params as never)
      return
    }
    void this.answer(msg.id, msg.method, msg.params)
  }

  private async answer(id: number | string, method: string, params: unknown) {
    const handler = this.handlers.get(method)
    if (!handler) return this.send({ id, error: { code: -32601, message: method } })
    try {
      this.send({ id, result: await handler(params as never) })
    } catch (e) {
      this.send({ id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } })
    }
  }

  private end() {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.pending.values()) waiter.reject(new Error(ENDED))
    this.pending.clear()
    this.onEnd()
  }
}
