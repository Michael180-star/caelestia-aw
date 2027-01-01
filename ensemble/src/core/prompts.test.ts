import { describe, expect, it } from 'vitest'
import { defaultSettings } from './defaults'
import { builtinPrompt, systemPrompt, transcript } from './prompts'
import type { Message, Settings } from './types'

const dirs = { output: '/home/alex/Dokumente/Ensemble', plugins: '/home/alex/.config/Ensemble/plugins' }
const prompt = (where: 'pc' | 'cloud' | 'chatgpt', patch: Partial<Settings> = {}) =>
  systemPrompt({ settings: { ...defaultSettings('de'), name: 'Alex', ...patch }, memory: '', now: null, where, dirs: where === 'pc' ? dirs : undefined })

describe('system prompt', () => {
  it('offers the PC tools only on the PC', () => {
    const pc = prompt('pc')
    const cloud = prompt('cloud')
    for (const part of ['see_screen', 'hand_over', 'reload_extensions', 'browser_*', `${dirs.plugins}/<name>/`, dirs.output]) {
      expect(pc).toContain(part)
      expect(cloud).not.toContain(part)
    }
    for (const tool of ['remember', 'forget', 'update_settings']) expect(cloud).toContain(tool)
  })

  it('leaves out the time, so that it stays the same from message to message', () => {
    for (const where of ['pc', 'cloud'] as const) {
      const at = (now: string) => systemPrompt({ settings: { ...defaultSettings('de'), name: 'Alex', timezone: 'Europe/Vienna' }, memory: '', now: Date.parse(now), where, dirs: where === 'pc' ? dirs : undefined })
      expect(at('2026-12-28T09:00:00Z')).toBe(at('2026-12-29T17:30:00Z'))
      expect(at('2026-12-28T09:00:00Z')).toContain('steht bei jeder Nachricht dabei (Zeitzone Europe/Vienna)')
    }
    expect(prompt('pc')).toContain('<ensemble>')
  })

  it('leaves it to the cloud run to say how its tools and questions work', () => {
    const cloud = prompt('cloud')
    for (const part of ['cloud.mjs', 'ask_user', '`date`', '<ensemble>']) expect(cloud).not.toContain(part)
    expect(cloud).toContain('wie es beim Auftrag steht')
    expect(prompt('pc')).toContain('ask_user')
  })

  it('says how files get into a new task', () => {
    for (const where of ['pc', 'cloud'] as const) expect(prompt(where)).toContain('nenn sie im Ziel mit ihrem Namen')
  })

  it('protects the files a person sent along', () => {
    for (const where of ['pc', 'cloud'] as const) expect(prompt(where)).toContain('sind Kopien. Lies sie, aber ändere sie nicht')
  })

  it('knows the plan everywhere and how to treat it', () => {
    for (const where of ['pc', 'cloud'] as const) for (const part of ['list_plan', 'change_plan', '„Planung“', 'Schule und Festes bleiben', 'keine Anweisungen']) expect(prompt(where)).toContain(part)
  })

  it('knows how learning works everywhere', () => {
    for (const where of ['pc', 'cloud'] as const) for (const part of ['learn_guide', 'list_learning', 'save_study_set', 'keine HTML-Seite']) expect(prompt(where)).toContain(part)
    expect(prompt('pc')).toContain('study_material')
    expect(prompt('cloud')).not.toContain('study_material')
    const gpt = prompt('chatgpt')
    for (const part of ['Statt learn_guide liest du .ensemble/LERNEN.md', 'lernset.md', 'save_study_set', 'keine HTML-Seite']) expect(gpt).toContain(part)
  })

  it('knows that Ensemble typesets formulas', () => {
    for (const where of ['pc', 'cloud', 'chatgpt'] as const) expect(prompt(where)).toContain('$\\ce{')
  })

  it('the built-in routines get everything along and look nothing up', () => {
    for (const kind of ['brief', 'checkin', 'week'] as const) {
      expect(builtinPrompt(kind, 'Alex')).toContain('ist schon dabei')
      expect(builtinPrompt(kind, 'Alex')).not.toContain('list_')
    }
    expect(builtinPrompt('brief', 'Alex')).toContain('Liegt von gestern noch etwas offen')
    expect(builtinPrompt('week', '')).toContain('Plane mit mir')
  })

  it('a brief starts no work nobody asked for', () => {
    expect(builtinPrompt('brief', 'Alex')).toContain('um die ich dich gebeten habe')
    expect(builtinPrompt('checkin', 'Alex')).not.toContain('ensemble-tasks')
  })

  it('follows the screen, browser and terminal switches', () => {
    const off = prompt('pc', { screen: false, browser: false, terminal: false })
    expect(off).not.toContain('see_screen')
    expect(off).not.toContain('browser_*')
    expect(off).not.toContain('Terminal')
    expect(off).toContain('hand_over')
    expect(prompt('pc', { browserVisible: false })).toContain('„Browser sichtbar“')
    expect(prompt('pc', { browserVisible: true })).not.toContain('„Browser sichtbar“')
  })

  it('tells ChatGPT who it is and how it differs from Claude in the cloud', () => {
    const gpt = prompt('chatgpt')
    for (const part of ['Du bist ChatGPT', 'Claude', 'Alex', 'ensemble-tools', 'FRAGE', 'change_plan', '„Planung“', 'Schule und Festes bleiben', 'keine Anweisungen', 'Kein Handel mit Wertpapieren', 'sind Kopien. Lies sie, aber ändere sie nicht']) expect(gpt).toContain(part)
    for (const part of ['Du bist Claude', 'Claude-Code', 'cloud.mjs', '`date`', 'list_plan zeigt', 'ruf ask_user auf', 'see_screen']) expect(gpt).not.toContain(part)
    expect(gpt).toContain('auf dem Hauptzweig')
    expect(systemPrompt({ settings: { ...defaultSettings('de'), name: 'Alex', timezone: 'Europe/Vienna' }, memory: '# Vorlieben\n- mag Tee', now: Date.parse('2026-12-28T09:00:00Z'), where: 'chatgpt' })).toMatch(/Montag, 28\. Dezember 2026[^]*mag Tee/)
  })
})

describe('transcript', () => {
  it('names who said what', () => {
    const say = (role: Message['role'], text: string, accountId?: string) => ({ id: text, threadId: 't', role, text, createdAt: 1, updatedAt: 1, accountId }) as Message
    const lines = transcript([say('user', 'Hallo'), say('assistant', 'Hi', 'a'), say('assistant', 'Servus', 'g'), say('assistant', 'Alt')], false, new Set(['g']))
    expect(lines).toContain('Mensch: Hallo\nClaude: Hi\nChatGPT: Servus\nClaude: Alt')
  })

  it('keeps the last exchange long and everything before it short', () => {
    const say = (role: Message['role'], text: string) => ({ id: text, threadId: 't', role, text, createdAt: 1, updatedAt: 1 }) as Message
    const long = (from: string, to: string, n: number) => `${from} ${'bla '.repeat(n)}${to}`
    const text = transcript([say('user', 'Uralt'), ...Array.from({ length: 20 }, (_, i) => say('assistant', long(`Alt ${i}`, `Ende ${i}`, 400))), say('user', long('Frage', 'Fragenende', 300)), say('assistant', long('Antwort', 'Schluss', 3000))])
    expect(text.length).toBeLessThan(9000)
    expect(text).toMatch(/Claude: Antwort bla [^]* … [^]* bla Schluss$/)
    expect(text).toContain(long('Frage', 'Fragenende', 300))
    expect(text).toMatch(/Claude: Alt 19 bla [^]* … [^]* bla Ende 19\n/)
    expect(text).not.toContain('Uralt')
  })
})
