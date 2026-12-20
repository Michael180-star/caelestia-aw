import { describe, expect, it } from 'vitest'
import { FireError, fireRoutine, parseRoutineInput } from './fire'

const now = Date.parse('2026-12-19T10:00:00Z')

function server(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }) as unknown as typeof globalThis.fetch
  return { fetch, calls }
}

describe('fireRoutine', () => {
  it('posts the run payload with the routine token and returns the session', async () => {
    const s = server(200, { type: 'routine_fire', claude_code_session_id: 'session_01', claude_code_session_url: 'https://claude.ai/code/session_01' })
    expect(await fireRoutine(s.fetch, 'trig_01ABC', 'sk-ant-oat01-x', 'lauf=r1 zweig=main', now)).toEqual({ sessionId: 'session_01', url: 'https://claude.ai/code/session_01' })
    const { url, init } = s.calls[0]
    expect(url).toBe('https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire')
    const headers = init.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer sk-ant-oat01-x')
    expect(headers['anthropic-version']).toBe('2023-06-01')
    expect(headers['anthropic-beta']).toBe('experimental-cc-routine-2026-04-01')
    expect(JSON.parse(init.body as string)).toEqual({ text: 'lauf=r1 zweig=main' })
  })

  it('turns 429 into a limit until Retry-After, auth and missing routines into their reasons', async () => {
    const limited = await fireRoutine(server(429, { error: { message: 'Too many' } }, { 'retry-after': '120' }).fetch, 'trig_1', 't', 'x', now).catch((e) => e)
    expect(limited).toBeInstanceOf(FireError)
    expect(limited).toMatchObject({ status: 429, reason: 'limit', retryAt: now + 120_000, message: 'Too many' })
    const fallback = await fireRoutine(server(429, '').fetch, 'trig_1', 't', 'x', now).catch((e) => e)
    expect(fallback.retryAt).toBe(now + 15 * 60_000)
    expect((await fireRoutine(server(401, '{}').fetch, 'trig_1', 't', 'x', now).catch((e) => e)).reason).toBe('token')
    expect((await fireRoutine(server(404, '{}').fetch, 'trig_1', 't', 'x', now).catch((e) => e)).reason).toBe('routine')
    expect((await fireRoutine(server(500, 'boom').fetch, 'trig_1', 't', 'x', now).catch((e) => e)).reason).toBe('other')
  })

  it('refuses a malformed routine id without calling out', async () => {
    const s = server(200, {})
    expect((await fireRoutine(s.fetch, '../x', 't', 'x', now).catch((e) => e)).reason).toBe('routine')
    expect(s.calls).toHaveLength(0)
  })
})

describe('parseRoutineInput', () => {
  it('takes a bare id, the fire url or a whole curl command', () => {
    expect(parseRoutineInput('  trig_01ABC ')).toEqual({ id: 'trig_01ABC', token: null })
    expect(parseRoutineInput('https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire')).toEqual({ id: 'trig_01ABC', token: null })
    const curl = `curl -X POST https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire \\
  -H "Authorization: Bearer sk-ant-oat01-abc_DEF-123" \\
  -H "anthropic-version: 2023-06-01"`
    expect(parseRoutineInput(curl)).toEqual({ id: 'trig_01ABC', token: 'sk-ant-oat01-abc_DEF-123' })
  })

  it('returns no id for text that is not one', () => {
    expect(parseRoutineInput('')).toEqual({ id: null, token: null })
    expect(parseRoutineInput('meine routine')).toEqual({ id: null, token: null })
    expect(parseRoutineInput('https://claude.ai/code/routines')).toEqual({ id: null, token: null })
  })
})
