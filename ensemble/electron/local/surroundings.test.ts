import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { surroundings } from './surroundings'

const root = mkdtempSync(join(tmpdir(), 'ensemble-around-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function write(path: string, text: string) {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
  return full
}

describe('what a PC has lying around for Claude Code', () => {
  it('finds instructions, skills and rules', async () => {
    const guides = [write('home/CLAUDE.md', 'Immer pnpm.'), write('projekt/CLAUDE.md', 'Tests zuerst.'), write('zweites/.claude/CLAUDE.md', 'x')]
    write('zweites/CLAUDE.md', '  \n')
    write('home/skills/lebenslauf/SKILL.md', '---\nname: lebenslauf\n---')
    write('home/skills/synced/abc/pdf/SKILL.md', '---\n---')
    write('home/skills/leer/notiz.txt', '')
    write('projekt/.claude/skills/release/SKILL.md', '---\n---')
    write('home/settings.json', '{"enabledPlugins":{"a@b":true}}')
    write('projekt/.claude/settings.local.json', '{"permissions":{"deny":["Read(./.env)"]}}')
    expect(await surroundings(join(root, 'home'), [join(root, 'projekt'), join(root, 'zweites')])).toEqual({ guides, skills: ['lebenslauf', 'release'], rules: { guarded: true, plugins: ['a@b'] } })
  })

  it('is fine with nothing at all', async () => {
    write('kaputt/settings.json', '{nein')
    expect(await surroundings(join(root, 'kaputt'), [join(root, 'gibt-es-nicht')])).toEqual({ guides: [], skills: [], rules: { guarded: false, plugins: [] } })
  })
})
