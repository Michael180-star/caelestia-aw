import { describe, expect, it } from 'vitest'
import { clean } from './clean'

describe('clean', () => {
  it('keeps what was said', () => {
    expect(clean(' Kannst du mir bitte die Hausaufgaben eintragen? ')).toBe('Kannst du mir bitte die Hausaufgaben eintragen?')
    expect(clean('Danke, das war hilfreich.')).toBe('Danke, das war hilfreich.')
  })

  it('drops what Whisper makes up on silence', () => {
    expect(clean('Untertitel im Auftrag des ZDF für funk, 2017')).toBe('')
    expect(clean(' Untertitel der Amara.org-Community')).toBe('')
    expect(clean('Vielen Dank fürs Zuschauen!')).toBe('')
    expect(clean(' Thank you for watching.')).toBe('')
    expect(clean('[Musik]')).toBe('')
    expect(clean('(Applaus) *Musik* ♪')).toBe('')
  })

  it('keeps real speech next to made-up parts', () => {
    expect(clean('Wie spät ist es? Untertitel im Auftrag des ZDF, 2020')).toBe('Wie spät ist es?')
    expect(clean('[Musik] Mach bitte das Licht aus.')).toBe('Mach bitte das Licht aus.')
  })
})
