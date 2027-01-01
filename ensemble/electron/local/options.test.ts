import { describe, expect, it } from 'vitest'
import { extensionsText, houseRules, sessionOptions } from './options'

const kit = { system: 'SYSTEM', notes: ['BROWSER FEHLT'], guides: [] as string[], rules: { guarded: false, plugins: [] as string[] }, locked: [] as string[], servers: { Gmail: { type: 'http' as const, url: 'https://example.test/mcp' } }, plugins: ['/p/eins'] }

describe('the lean session on the PC', () => {
  const lean = sessionOptions('lean', kit)

  it('carries its own short instructions, five tools and nothing from the disk or the account', () => {
    expect(lean.systemPrompt).toMatch(/^SYSTEM\n\nBROWSER FEHLT\n\n/)
    expect(lean.systemPrompt).toContain('load_extensions')
    expect(lean.tools).toEqual(['Bash', 'Read', 'Write', 'Edit', 'WebSearch'])
    expect(lean.settingSources).toEqual([])
    expect(lean.strictMcpConfig).toBe(true)
    expect(lean.mcpServers).toEqual({})
    expect(lean.plugins).toEqual([])
    expect(lean.settings).toMatchObject({ syncClaudeAiPlugins: false, syncClaudeAiSkills: false, disableClaudeAiConnectors: true, disableBundledSkills: true, autoMemoryEnabled: false })
    expect(lean.env).toMatchObject({ ENABLE_TOOL_SEARCH: 'false', ENABLE_CLAUDEAI_MCP_SERVERS: 'false', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1' })
  })

  it('writes to the short cache, asks for no title and lets the server do the safety check', () => {
    expect(lean.settings).toMatchObject({ promptCacheTtl: '5m', autoCompactWindow: 100_000, bashOutputMaxChars: 16_000 })
    expect(lean.title).toBe('Ensemble')
    expect(lean.settingsDelivery).toBe('initialize')
    expect(lean.env).toMatchObject({ CLAUDE_CODE_AUTO_MODE_SERVER: '1' })
  })

  it('leaves out what is locked', () => {
    expect(sessionOptions('lean', { ...kit, locked: ['Bash', 'Write', 'Edit'] }).tools).toEqual(['Read', 'WebSearch'])
  })

  it('names the instructions a folder brings along', () => {
    expect(sessionOptions('lean', { ...kit, guides: ['/home/alex/projekt/CLAUDE.md'] }).systemPrompt).toContain('/home/alex/projekt/CLAUDE.md')
    expect(lean.systemPrompt).not.toContain('CLAUDE.md')
  })

  it('stops for loading more once load_extensions has run', async () => {
    const [{ matcher, hooks }] = lean.hooks!.PostToolUse!
    expect(matcher).toBe('mcp__ensemble__load_extensions')
    expect(await hooks[0]({} as never, undefined, {} as never)).toMatchObject({ continue: false })
  })

  it('still obeys the rules the human set for Claude Code, without the plugins next to them', () => {
    const guarded = sessionOptions('lean', { ...kit, rules: { guarded: true, plugins: ['a@b'] } })
    expect(guarded.settingSources).toEqual(['user', 'project', 'local'])
    expect(guarded.settings).toMatchObject({ enabledPlugins: { 'a@b': false } })
  })
})

describe('the full session on the PC', () => {
  it('brings connections, plugins, skills and agents, and still saves where nothing is lost', () => {
    const links = sessionOptions('links', kit)
    expect(links.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: 'SYSTEM\n\nBROWSER FEHLT' })
    expect(links.tools).toBeUndefined()
    expect(links.settingSources).toEqual(['user', 'project', 'local'])
    expect(links.mcpServers).toEqual(kit.servers)
    expect(links.plugins).toEqual([{ type: 'local', path: '/p/eins' }])
    expect(links.settings).toMatchObject({ promptCacheTtl: '5m', autoCompactWindow: 100_000, enabledPlugins: { 'superpowers@synced': false } })
    expect(links.hooks).toBeUndefined()
    expect(links.env).toEqual({ CLAUDE_CODE_AUTO_MODE_SERVER: '1' })
  })

  it('is what it always was when saving is switched off', () => {
    const all = sessionOptions('all', kit)
    expect(all.settings).toBeUndefined()
    expect(all).toMatchObject({ settingSources: ['user', 'project', 'local'], mcpServers: kit.servers })
  })
})

describe('rules of the human in the settings of Claude Code', () => {
  it('count as soon as something is forbidden, asked for or hooked', () => {
    expect(houseRules([null, {}, { model: 'x', permissions: { allow: ['Bash(ls *)'] } }])).toEqual({ guarded: false, plugins: [] })
    expect(houseRules([{ permissions: { deny: ['Read(./.env)'] } }]).guarded).toBe(true)
    expect(houseRules([{ permissions: { ask: ['Bash(git push *)'] } }]).guarded).toBe(true)
    expect(houseRules([{ hooks: { PreToolUse: [{ hooks: [] }] } }]).guarded).toBe(true)
    expect(houseRules([{ hooks: {} }, { permissions: { deny: [] } }]).guarded).toBe(false)
  })

  it('names every plugin that is switched on', () => {
    expect(houseRules([{ enabledPlugins: { 'a@b': true, 'c@d': false } }, { enabledPlugins: { 'e@f': ['1.0'] } }]).plugins).toEqual(['a@b', 'e@f'])
  })
})

describe('what load_extensions offers', () => {
  it('names what there is', () => {
    const text = extensionsText({ browser: true, servers: ['github', 'notion'], plugins: ['karten'], skills: ['lebenslauf'] })
    expect(text).toMatch(/Browser.*Gmail.*github, notion.*karten.*lebenslauf/s)
  })

  it('does not promise what is missing', () => {
    const text = extensionsText({ browser: false, servers: [], plugins: [], skills: [] })
    expect(text).not.toMatch(/Browser/)
    expect(text).not.toMatch(/\(\)|: ,|undefined/)
  })
})
