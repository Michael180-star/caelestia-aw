import { describe, expect, it } from 'vitest'
import { compareStamps, newRepoUrl, tokenUrl } from './setup'

describe('setup links', () => {
  it('prefills a private repo and a one-year token that may only write contents', () => {
    expect(newRepoUrl()).toBe('https://github.com/new?name=ensemble-daten&visibility=private')
    const url = new URL(tokenUrl('alex/ensemble-daten', Date.parse('2026-12-19T10:00:00Z')))
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ name: 'Ensemble 2026-12-19', expires_in: '366', contents: 'write', target_name: 'alex' })
    expect(new URL(tokenUrl('', 0)).searchParams.has('target_name')).toBe(false)
  })

  it('compares version stamps by their numbers', () => {
    expect(compareStamps('1 0.2.0', '1 0.10.0')).toBeLessThan(0)
    expect(compareStamps('2 0.1.0', '1 0.9.9')).toBeGreaterThan(0)
    expect(compareStamps('1 0.1.0', '1 0.1.0')).toBe(0)
  })
})
