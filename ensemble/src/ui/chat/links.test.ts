import { describe, expect, it } from 'vitest'
import { splitLinks } from './links'

describe('links in a notice', () => {
  it('leaves text without an address alone', () => {
    expect(splitLinks('Das Limit ist erreicht.')).toEqual([{ text: 'Das Limit ist erreicht.' }])
  })

  it('cuts out addresses and shows them without https', () => {
    expect(splitLinks('Schau nach: https://github.com/alex/daten/pull/2')).toEqual([{ text: 'Schau nach: ' }, { text: 'github.com/alex/daten/pull/2', url: 'https://github.com/alex/daten/pull/2' }])
  })

  it('keeps the punctuation after an address in the text', () => {
    expect(splitLinks('(siehe https://example.test/a?b=1). Danach weiter')).toEqual([
      { text: '(siehe ' },
      { text: 'example.test/a?b=1', url: 'https://example.test/a?b=1' },
      { text: '). Danach weiter' },
    ])
  })
})
