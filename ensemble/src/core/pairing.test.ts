import { describe, expect, it } from 'vitest'
import { older, pairingCode, phoneVersion, readPairing } from './pairing'
import type { Device } from './types'

const pairing = { repo: 'alex/ensemble-daten', github: 'github_pat_11ABC', routines: { acc_1: 'sk-ant-oat01-xyz' } }

describe('pairing code', () => {
  it('carries repo, GitHub token and routine tokens and survives line breaks from pasting', () => {
    const code = pairingCode(pairing)
    expect(code).toMatch(/^ensemble1\.[A-Za-z0-9_-]+$/)
    expect(readPairing(code)).toEqual(pairing)
    expect(readPairing(` ${code.slice(0, 20)}\n${code.slice(20)} `)).toEqual(pairing)
  })

  it('is found behind the sentence that explains it to other scanners', () => {
    expect(readPairing(`Öffne Ensemble auf dem Handy und scanne dort. ${pairingCode(pairing)}`)).toEqual(pairing)
  })

  it('takes the way to the school along', () => {
    const untis = { server: 'beispiel.webuntis.com', school: 'testschule', name: 'Testschule', user: 'alex', password: 'geheim' }
    expect(readPairing(pairingCode({ ...pairing, untis, calendar: { url: 'https://example.test/a.ics' } }))).toEqual({ ...pairing, untis, calendar: { url: 'https://example.test/a.ics' } })
    expect(readPairing(pairingCode({ ...pairing, untis: { url: 'https://beispiel.webuntis.com/a.ics' } }))).toEqual({ ...pairing, untis: { url: 'https://beispiel.webuntis.com/a.ics' } })
  })

  it('refuses anything that is not a complete code', () => {
    const code = pairingCode(pairing)
    expect(readPairing('github_pat_11ABC')).toBeNull()
    expect(readPairing(code.slice(0, -12))).toBeNull()
    expect(readPairing('ensemble1.bm9wZQ')).toBeNull()
    expect(readPairing(pairingCode({ ...pairing, repo: 'kein repo' }))).toBeNull()
  })
})

describe('the app on the phone', () => {
  const device = (id: string, kind: Device['kind'], seenAt: number, version?: string): Device => ({ id, name: id, kind, seenAt, freeSubscription: false, version })
  const of = (...list: Device[]) => phoneVersion(Object.fromEntries(list.map((d) => [d.id, d])))

  it('is known by what the phone reported last', () => {
    expect(of(device('alt', 'android', 1, '0.4.0'), device('neu', 'android', 2, '0.5.0'), device('pc', 'desktop', 3, '0.6.0'))).toBe('0.5.0')
    expect(of(device('uralt', 'android', 1))).toBe('')
    expect(of(device('pc', 'desktop', 3, '0.6.0'))).toBeNull()
  })

  it('is older number by number, not letter by letter', () => {
    expect(older('0.5.0', '0.6.0')).toBe(true)
    expect(older('0.9.0', '0.10.0')).toBe(true)
    expect(older('', '0.6.0')).toBe(true)
    expect(older('0.6.0', '0.6.0')).toBe(false)
    expect(older('0.10.0', '0.9.2')).toBe(false)
    expect(older('1.0.0', '0.9.9')).toBe(false)
  })
})
