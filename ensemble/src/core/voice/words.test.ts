import { describe, expect, it } from 'vitest'
import { joined, lastWord, written, type Piece } from './words'

const p = (at: number, text: string): Piece => ({ at, text })

describe('words', () => {
  it('are put together as the model spaces them', () => {
    expect(written([p(0, ' Ge'), p(200, 'rade'), p(400, ','), p(600, ' am'), p(800, ' 3.'), p(1000, '5')])).toBe('Gerade, am 3.5')
    expect(written([])).toBe('')
  })

  it('get a line of their own after a long pause', () => {
    const list = [p(0, ' Milch'), p(200, '.'), p(1500, ' Brot'), p(2000, ' kaufen')]
    expect(written(list, '\n')).toBe('Milch.\nBrot kaufen')
    expect(written(list)).toBe('Milch. Brot kaufen')
    expect(written([p(0, ' Milch'), p(1400, '.'), p(1500, ' Brot')], '\n')).toBe('Milch.\nBrot')
  })

  it('of a new stretch start with a word and keep their time', () => {
    expect(joined([p(40, '.'), p(80, 'und'), p(200, ' dann')], 1000)).toEqual([p(1080, ' und'), p(1200, ' dann')])
    expect(joined([p(40, ',')], 1000)).toEqual([])
  })

  it('end with the last letter, not with the full stop after it', () => {
    expect(lastWord([p(0, ' Ja'), p(900, '.')])?.at).toBe(0)
    expect(lastWord([p(0, ' 15'), p(900, '.')])?.at).toBe(0)
    expect(lastWord([])).toBeUndefined()
  })
})
