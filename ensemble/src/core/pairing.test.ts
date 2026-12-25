import { describe, expect, it } from 'vitest'
import { pairingCode, readPairing } from './pairing'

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
