import { describe, expect, it } from 'vitest'
import { importSections, remember, renderForPrompt } from './memory'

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

  it('renderForPrompt truncates notes before the profile', () => {
    const docs = { ...doc('/profil.md', '# Profil\n- Alex, Hamburg'), ...doc('/notizen.md', '# Notizen\n' + '- alt\n'.repeat(500) + '- neu') }
    const text = renderForPrompt(docs, 600)
    expect(text.startsWith('# Profil\n- Alex, Hamburg')).toBe(true)
    expect(text.endsWith('- neu')).toBe(true)
    expect(text.length).toBeLessThanOrEqual(600)
  })

  it('imports sections into the matching docs', () => {
    const out = importSections({}, '## Über mich\nWohnt in Wien\n## Vorlieben\n- Dunkles Design\n## Sonstiges\n* Hat einen Hund')
    expect(out['/profil.md']).toBe('# Profil\n- Wohnt in Wien\n')
    expect(out['/vorlieben.md']).toBe('# Vorlieben\n- Dunkles Design\n')
    expect(out['/notizen.md']).toBe('# Notizen\n- Hat einen Hund\n')
  })
})
