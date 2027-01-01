import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

interface Parts {
  resetOf(text: string, now: number): number | null
  stepOf(lang: string, name: string, input: Record<string, unknown>): string | null
  verdict(said: string): { status: string; text: string; needs?: string }
  protocol(path: string | undefined, since: number): { used: Record<string, number>; size: number; lines: number; texts: string[] }
  cut(text: string, max: number): [string, string]
}

const { resetOf, stepOf, verdict, protocol, cut } = (await import(new URL('./hooks.mjs', import.meta.url).href)) as Parts

describe('pieces of the cloud hooks', () => {
  it('reads when a limit resets, in every way Claude Code says it', () => {
    const now = Date.parse('2026-12-30T21:30:20Z')
    const at = (text: string) => {
      const reset = resetOf(`You've hit your 5-hour limit · resets ${text}`, now)
      return reset === null ? null : new Date(reset).toISOString()
    }
    expect(at('4:34am (Europe/Vienna)')).toBe('2026-12-31T03:34:00.000Z')
    expect(at('11pm (Europe/Vienna)')).toBe('2026-12-30T22:00:00.000Z')
    expect(at('10:30pm (Europe/Vienna)')).toBe('2026-12-31T21:30:00.000Z')
    expect(at('12am (UTC)')).toBe('2026-12-31T00:00:00.000Z')
    expect(at('Jan 2, 10am (Europe/Vienna)')).toBe('2027-01-02T09:00:00.000Z')
    expect(at('Jan 2 at 9:15am (Europe/Vienna)')).toBe('2027-01-02T08:15:00.000Z')
    expect(at('Dec 31 at 12pm (America/New_York)')).toBe('2026-12-31T17:00:00.000Z')
    expect(at('soon')).toBeNull()
    expect(at('4am (Nirgendwo/Nix)')).toBeNull()
  })

  it('turns what Claude does into a short sentence for the human', () => {
    const own = { command: "cd /tmp/x && ensemble tool change_plan '{}'; ensemble file a.pdf", description: 'Trägt ein' }
    expect(stepOf('de', 'Bash', own)).toBeNull()
    expect(stepOf('de', 'Bash', { command: 'ensemble web "https://www.example.test/a?b=1" | head -50' })).toBe('Liest: www.example.test')
    expect(stepOf('en', 'Bash', { command: 'node /home/u/daten/.ensemble/cloud.mjs web https://example.test 12000' })).toBe('Reading: example.test')
    expect(stepOf('de', 'Bash', { command: 'python3 a.py && ensemble file a.pdf', description: 'Baut das PDF' })).toBe('Baut das PDF')
    expect(stepOf('de', 'Bash', { command: `python3 - ${'x'.repeat(200)}` })).toHaveLength(90)
    expect(stepOf('en', 'Edit', { file_path: '/tmp/a/plan.md' })).toBe('Editing: plan.md')
    expect(stepOf('de', 'mcp__claude_ai_Google_Drive__search_files', {})).toBe('Nutzt: Google Drive (search files)')
    expect(stepOf('xx', 'WebFetch', { url: 'https://example.test/lang' })).toBe('Liest: example.test')
    expect(stepOf('de', 'ToolSearch', { query: 'x' })).toBeNull()
    expect(stepOf('de', 'Bash', {})).toBeNull()
  })

  it('knows a question, a failure and the wish for connections only at the beginning', () => {
    expect(verdict('Hier ist die Antwort.\n\nFRAGE: kommt später')).toEqual({ status: 'done', text: 'Hier ist die Antwort.\n\nFRAGE: kommt später' })
    expect(verdict('**FRAGE:** Wien oder Graz?')).toEqual({ status: 'ask', text: 'Wien oder Graz?' })
    expect(verdict('VERBINDUNGEN: **Gmail**\nIch brauche die Mails.')).toMatchObject({ status: 'ask', needs: 'Gmail' })
    expect(verdict('')).toEqual({ status: 'done', text: '' })
  })

  it('adds up a session, also with broken lines, subagents and error messages in it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ensemble-teile-'))
    const line = (id: string, text: string, tokens: number, more: object = {}) =>
      JSON.stringify({ type: 'assistant', ...more, message: { id, model: 'claude', content: [{ type: 'text', text }], usage: { input_tokens: 1, cache_read_input_tokens: tokens, cache_creation_input_tokens: 2, output_tokens: 3 } } })
    const synthetic = JSON.stringify({ type: 'assistant', message: { id: 'e', model: '<synthetic>', content: [{ type: 'text', text: 'API Error' }], usage: { input_tokens: 0 } } })
    const file = join(dir, 'a.jsonl')
    writeFileSync(file, [line('m1', 'Eins', 10), line('m1', 'Eins', 10), line('s1', 'Unter-Agent', 500, { isSidechain: true }), synthetic, '{"type":"assistant", kaputt', line('m2', 'Zwei', 20), ''].join('\n'))
    expect(protocol(file, 0)).toEqual({ used: { input: 3, cacheRead: 530, cacheWrite: 6, output: 9, calls: 3 }, size: 26, lines: 6, texts: ['Eins', 'Eins', 'Zwei'] })
    expect(protocol(file, 5).texts).toEqual(['Zwei'])
    expect(protocol(undefined, 0)).toMatchObject({ used: { calls: 0 }, texts: [] })
    rmSync(dir, { recursive: true })
  })

  it('cuts long texts where a line or a word ends', () => {
    expect(cut('kurz', 10)).toEqual(['kurz', ''])
    expect(cut('eins zwei\ndrei vier fünf', 14)).toEqual(['eins zwei', 'drei vier fünf'])
    expect(cut('ein ganz langer Satz', 15)).toEqual(['ein ganz langer', 'Satz'])
    expect(cut('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(15)])
  })
})
