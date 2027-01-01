import { afterAll, describe, expect, it } from 'vitest'
import { cloudWorld, job, openRun } from './assets/testkit'
import { AGENTS, gearFor, richest, serves, SETTINGS_FILE, settingsFor } from './gear'

describe('what a cloud session takes along', () => {
  const gear = (text: string) => gearFor(text, { thrifty: true })

  it('takes connections only when the words ask for an account of the human', () => {
    const wanted = ['Fass meine neuen Mails zusammen', 'Was ist in meinem Postfach?', 'Schau in Gmail nach der Rechnung', 'Leg den Bericht in Google Drive ab', 'Lade es in mein Drive hoch', 'Such die Seite in Notion', 'Steht etwas in der letzten E-Mail von der Bank?', 'Trag das in den Google-Kalender ein', 'Check my inbox', 'Summarize my unread emails']
    for (const text of wanted) expect([text, gear(text)]).toEqual([text, 'links'])
    const plain = ['Was steht heute an?', 'Erklär mir chemische Verbindungen', 'Lineare Funktionen üben', 'Schreib eine E-Mail an die Lehrerin', 'Trag Zahnarzt in den Kalender ein', 'Mal etwas auf ein Canvas', 'I have no notion of it', 'Bau mir eine Präsentation über Mailserver', '']
    for (const text of plain) expect([text, gear(text)]).toEqual([text, 'lean'])
  })

  it('takes connections for a command of Claude Code and everything for a crew of agents', () => {
    expect([gear('/lebenslauf für die Bäckerei'), gear('/plugin:pruefen')]).toEqual(['links', 'links'])
    expect([gear('/home/alex/notiz.txt lesen'), gear('1/2 rechnen')]).toEqual(['lean', 'lean'])
    expect([gear('Nimm dafür Unter-Agenten'), gear('Use three subagents for this')]).toEqual(['all', 'all'])
    expect(gear('Schreib eine Mail an den Agenten')).toBe('lean')
  })

  it('remembers what a task needed, and takes everything when saving is off', () => {
    expect(gearFor('Was steht heute an?', { thrifty: true, links: true })).toBe('links')
    expect(gearFor('Was steht heute an?', { thrifty: false })).toBe('all')
  })

  it('knows which run can do which job', () => {
    expect(serves('links', 'lean')).toBe(true)
    expect(serves('lean', 'links')).toBe(false)
    expect(serves('all', 'links')).toBe(true)
    expect(richest(['lean', 'links', 'lean'])).toBe('links')
    expect(richest([])).toBe('lean')
  })
})

describe('the settings of a cloud session', () => {
  const read = (gear: Parameters<typeof settingsFor>[0]) => JSON.parse(settingsFor(gear)) as Record<string, any>

  it('let the hooks do the work in every gear', () => {
    for (const gear of ['lean', 'links', 'all'] as const) {
      const { hooks } = read(gear)
      const commands = (event: string) => hooks[event].flatMap((m: { hooks: { command: string }[] }) => m.hooks.map((h) => h.command.replace('node "$CLAUDE_PROJECT_DIR/.ensemble/cloud.mjs" hook ', '')))
      expect(commands('UserPromptSubmit')).toEqual(['prompt 1', 'prompt 2', 'prompt 3', 'prompt 4'])
      expect(commands('SessionStart')).toEqual(['compact 1', 'compact 2', 'compact 3', 'compact 4'])
      expect(hooks.SessionStart[0].matcher).toBe('compact')
      expect([commands('PostToolUse'), commands('Stop'), commands('StopFailure')]).toEqual([['tool'], ['stop'], ['failure']])
      expect(hooks.Stop[0].hooks[0].timeout).toBe(7200)
    }
  })

  it('leave at home what the job does not need', () => {
    expect(read('lean')).toMatchObject({ agent: 'ensemble', allowedMcpServers: [], promptCacheTtl: '5m', effortLevel: 'medium' })
    expect(read('links')).toMatchObject({ agent: 'ensemble-verbindungen', promptCacheTtl: '5m' })
    expect(read('links').allowedMcpServers).toBeUndefined()
    expect(read('all').agent).toBeUndefined()
    expect(read('all').disableBundledSkills).toBeUndefined()
  })

  it('name agents that exist and say what holds without a job', () => {
    for (const gear of ['lean', 'links'] as const) {
      const text = AGENTS[`.claude/agents/${read(gear).agent}.md`]
      expect(text).toContain(`name: ${read(gear).agent}\n`)
      expect(text).toContain('.ensemble/CLOUD.md')
    }
  })
})

describe('the worker', () => {
  const w = cloudWorld({ 'state/settings.json': '{}', [SETTINGS_FILE]: settingsFor('lean') })
  afterAll(() => w.close())

  it('knows its own gear', async () => {
    for (const gear of ['lean', 'links', 'all'] as const) {
      w.sessionWrite({ [SETTINGS_FILE]: settingsFor(gear) })
      const { s } = await openRun(w, `r-${gear}`, { [`j-${gear}`]: job(`j-${gear}`) })
      expect(s.alive()).toMatchObject({ gear })
    }
  })
})
