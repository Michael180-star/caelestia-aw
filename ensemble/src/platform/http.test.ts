import { describe, expect, it, vi } from 'vitest'
import { directBlobs } from './http'

const blob = 'https://api.github.com/repos/alex/ensemble-daten/git/blobs'
const reply = (text: string) => vi.fn<typeof fetch>(async () => new Response(text))
const read = async (res: Promise<Response>) => (await res).text()

describe('files past the native bridge on the phone', () => {
  it('go straight to GitHub, everything else keeps its way', async () => {
    const direct = reply('direct')
    const native = reply('native')
    const both = directBlobs(direct, native)
    expect(await read(both(blob, { method: 'POST', body: 'x' }))).toBe('direct')
    expect(await read(both(`${blob}/abc`))).toBe('direct')
    expect(await read(both('https://api.github.com/repos/alex/ensemble-daten/git/trees'))).toBe('native')
    expect(await read(both('https://api.anthropic.com/v1/claude_code/routines/trig_1/fire', { method: 'POST' }))).toBe('native')
    expect(direct.mock.calls[0]).toEqual([blob, { method: 'POST', body: 'x' }])
  })

  it('an answer counts, also a refusal; only a blocked way falls back to the bridge', async () => {
    const native = reply('native')
    const refused = vi.fn<typeof fetch>(async () => new Response('Bad credentials', { status: 401 }))
    expect((await directBlobs(refused, native)(blob)).status).toBe(401)
    expect(native).not.toHaveBeenCalled()
    const blocked = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('Failed to fetch')))
    expect(await read(directBlobs(blocked, native)(blob))).toBe('native')
  })
})
