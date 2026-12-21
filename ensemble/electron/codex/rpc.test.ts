import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { Rpc, RpcError } from './rpc'

class FakeProcess extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  sent: Record<string, unknown>[] = []
  killed = false

  constructor() {
    super()
    createInterface({ input: this.stdin }).on('line', (line) => this.sent.push(JSON.parse(line)))
  }

  say(msg: unknown) {
    this.stdout.write(`${JSON.stringify(msg)}\n`)
  }

  kill() {
    this.killed = true
    this.emit('exit', null)
  }
}

const tick = () => new Promise((r) => setTimeout(r, 5))

describe('Rpc', () => {
  it('matches answers to requests', async () => {
    const proc = new FakeProcess()
    const rpc = new Rpc(proc)
    const a = rpc.request('account/read', { refreshToken: false })
    const b = rpc.request('account/rateLimits/read')
    await tick()
    expect(proc.sent.map((m) => m.method)).toEqual(['account/read', 'account/rateLimits/read'])
    proc.say({ id: proc.sent[1].id, error: { code: -32600, message: 'login nötig' } })
    proc.say({ id: proc.sent[0].id, result: { account: null } })
    expect(await a).toEqual({ account: null })
    await expect(b).rejects.toEqual(new RpcError('login nötig', -32600))
  })

  it('passes notifications to whoever listens', async () => {
    const proc = new FakeProcess()
    const rpc = new Rpc(proc)
    const seen: unknown[] = []
    const off = rpc.on('item/started', (p) => seen.push(p))
    proc.say({ method: 'item/started', params: { item: { id: '1' } } })
    proc.say({ method: 'turn/started', params: {} })
    await tick()
    off()
    proc.say({ method: 'item/started', params: { item: { id: '2' } } })
    await tick()
    expect(seen).toEqual([{ item: { id: '1' } }])
  })

  it('answers requests from the server and refuses unknown ones', async () => {
    const proc = new FakeProcess()
    const rpc = new Rpc(proc)
    rpc.handle('item/tool/call', async (p: { tool: string }) => ({ contentItems: [{ type: 'inputText', text: `ok ${p.tool}` }], success: true }))
    rpc.handle('item/fileChange/requestApproval', () => {
      throw new Error('kaputt')
    })
    proc.say({ id: 7, method: 'item/tool/call', params: { tool: 'add_output' } })
    proc.say({ id: 8, method: 'attestation/generate', params: {} })
    proc.say({ id: 9, method: 'item/fileChange/requestApproval', params: {} })
    await tick()
    expect(proc.sent.sort((a, b) => Number(a.id) - Number(b.id))).toEqual([
      { id: 7, result: { contentItems: [{ type: 'inputText', text: 'ok add_output' }], success: true } },
      { id: 8, error: { code: -32601, message: 'attestation/generate' } },
      { id: 9, error: { code: -32603, message: 'kaputt' } },
    ])
  })

  it('fails open requests and reports when the process ends', async () => {
    const proc = new FakeProcess()
    let ended = 0
    const rpc = new Rpc(proc, () => ended++)
    const open = rpc.request('turn/start', {})
    proc.emit('exit', 1)
    await expect(open).rejects.toThrow('ChatGPT wurde beendet.')
    await expect(rpc.request('account/read')).rejects.toThrow('ChatGPT wurde beendet.')
    expect(rpc.closed).toBe(true)
    expect(ended).toBe(1)
  })

  it('skips lines that are not JSON', async () => {
    const proc = new FakeProcess()
    const rpc = new Rpc(proc)
    const open = rpc.request('account/read')
    proc.stdout.write('WARN irgendwas\n')
    await tick()
    proc.say({ id: proc.sent[0].id, result: 1 })
    expect(await open).toBe(1)
  })
})
