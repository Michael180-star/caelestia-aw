import { describe, expect, it } from 'vitest'
import { bodyOf, forget, importSections, remember, renderForPrompt, withBody } from './memory'

const at = new Date('2026-12-11T09:00:00').getTime()
const doc = (path: string, content: string) => ({ [path]: { path, content, updatedAt: at } })

describe('memory', () => {
  it('remember appends a dated bullet to the topic doc', () => {
    expect(remember({}, 'Trinkt Kaffee schwarz', 'vorlieben', at)).toBe('# Vorlieben\n- Trinkt Kaffee schwarz (2026-12-11)\n')
  })

  it('remember ignores duplicates', () => {
    const docs = doc('/vorlieben.md', '# Vorlieben\n- Trinkt Kaffee schwarz (2026-12-01)\n')
    expect(remember(docs, 'trinkt kaffee  schwarz', 'vorlieben', at)).toBeNull()
  })

  it('shows a topic without its heading and puts it back when saving', () => {
    expect(bodyOf('# Planung\n- Gym am Abend\n')).toBe('- Gym am Abend')
    expect(bodyOf('- ohne Überschrift\n')).toBe('- ohne Überschrift')
    expect(bodyOf('# Planung\n')).toBe('')
    expect(withBody('planung', '# Planung\n- alt\n', '- Gym am Abend\n- Lernen nach der Schule\n\n')).toBe('# Planung\n- Gym am Abend\n- Lernen nach der Schule\n')
    expect(withBody('planung', '# Mein Plan\n- alt\n', '')).toBe('# Mein Plan\n')
    expect(withBody('planung', '- alt\n', '- neu')).toBe('# Planung\n- neu\n')
    expect(remember({ ...doc('/planung.md', withBody('planung', '', '- Gym am Abend')) }, 'Sonntag frei', 'planung', at)).toBe('# Planung\n- Gym am Abend\n- Sonntag frei (2026-12-11)\n')
  })

  it('forget removes matching bullets only, across topics or in one', () => {
    const docs = { ...doc('/vorlieben.md', '# Vorlieben\n- Trinkt Kaffee schwarz (2026-12-01)\n- Mag Jazz (2026-12-02)\n'), ...doc('/notizen.md', '# Notizen\n- Kaffee mit Lena am Freitag (2026-12-03)\n') }
    expect(forget(docs, 'kaffee')).toEqual({
      docs: { '/vorlieben.md': '# Vorlieben\n- Mag Jazz (2026-12-02)\n', '/notizen.md': '# Notizen\n' },
      removed: ['Trinkt Kaffee schwarz (2026-12-01)', 'Kaffee mit Lena am Freitag (2026-12-03)'],
    })
    expect(forget(docs, 'Kaffee', 'notizen').docs).toEqual({ '/notizen.md': '# Notizen\n' })
    expect(forget(docs, 'Vorlieben')).toEqual({ docs: {}, removed: [] })
    expect(forget(docs, '  ')).toEqual({ docs: {}, removed: [] })
  })

  it('renderForPrompt truncates notes before the profile', () => {
    const docs = { ...doc('/profil.md', '# Profil\n- Alex, Hamburg'), ...doc('/notizen.md', '# Notizen\n' + '- alt\n'.repeat(500) + '- neu') }
    const text = renderForPrompt(docs, 600)
    expect(text.startsWith('# Profil\n- Alex, Hamburg')).toBe(true)
    expect(text.endsWith('- neu')).toBe(true)
    expect(text.length).toBeLessThanOrEqual(600)
  })

  it('keeps preferences for planning in a topic of their own', () => {
    const docs = doc('/planung.md', remember({}, 'Gym lieber abends', 'planung', at)!)
    expect(docs['/planung.md'].content).toBe('# Planung\n- Gym lieber abends (2026-12-11)\n')
    expect(renderForPrompt({ ...docs, ...doc('/notizen.md', '# Notizen\n- x') })).toBe('# Planung\n- Gym lieber abends (2026-12-11)\n\n# Notizen\n- x')
    expect(importSections({}, '## Planung\n- Sonntag frei')['/planung.md']).toBe('# Planung\n- Sonntag frei\n')
  })

  it('imports sections into the matching docs', () => {
    const out = importSections({}, '## Über mich\nWohnt in Wien\n## Vorlieben\n- Dunkles Design\n## Sonstiges\n* Hat einen Hund')
    expect(out['/profil.md']).toBe('# Profil\n- Wohnt in Wien\n')
    expect(out['/vorlieben.md']).toBe('# Vorlieben\n- Dunkles Design\n')
    expect(out['/notizen.md']).toBe('# Notizen\n- Hat einen Hund\n')
  })
})
