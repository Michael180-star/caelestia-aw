import { describe, expect, it } from 'vitest'
import { fromBase32, totp } from './totp'

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('one-time passwords', () => {
  it('match the test vectors of RFC 6238', async () => {
    const vectors: [number, string][] = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]
    for (const [seconds, code] of vectors) expect(await totp(SECRET, seconds * 1000, 8)).toBe(code)
    expect(await totp(SECRET, 59_000)).toBe('287082')
  })

  it('read a key however it was typed and refuse what is none', () => {
    expect(new TextDecoder().decode(fromBase32('gezd gnbv-GY3T QOJQ==')!)).toBe('1234567890')
    expect(fromBase32('0189')).toBeNull()
    expect(fromBase32('  ')).toBeNull()
  })
})
