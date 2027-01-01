import { describe, expect, it } from 'vitest'
import { extensionsText, houseRules, sessionOptions } from './options'

const kit = { system: 'SYSTEM', notes: ['BROWSER FEHLT'], guides: [] as string[], rules: { guarded: false, plugins: [] as string[] }, locked: [] as string[], servers: { Gmail: { type: 'http' as const, url: 'https://example.test/mcp' } }, plugins: ['/p/eins'] }
const SHORT = { promptCacheTtl: '5m', autoMemoryEnabled: false, autoCompactWindow: 100_000, bashOutputMaxChars: 16_000, attribution: false, disableBundledSkills: true }

describe('the lean session on the PC', () => {
  const lean = sessionOptions('lean', kit)

  it('carries its own short instructions, few tools and nothing from the disk or the account', () => {
    expect(lean.systemPrompt).toMatch(/^SYSTEM\n\nBROWSER FEHLT\n\n/)
    expect(lean.systemPrompt).toContain('load_extensions')
    expect(lean.tools).toEqual(['Bash', 'Read', 'Write', 'Edit', 'WebSearch', 'ToolSearch'])
    expect(lean.settingSources).toEqual([])
    expect(lean.strictMcpConfig).toBe(true)
    expect(lean.mcpServers).toEqual({})
    expect(lean.plugins).toEqual([])
    expect(lean.settings).toMatchObject({ ...SHORT, syncClaudeAiPlugins: false, syncClaudeAiSkills: false, disableClaudeAiConnectors: true })
    expect(lean.env).toMatchObject({ ENABLE_CLAUDEAI_MCP_SERVERS: 'false', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1' })
  })

  it('asks for no title, keeps rare tools for later and lets the server do the safety check', () => {
    expect(lean.title).toBe('Ensemble')
    expect(lean.settingsDelivery).toBe('initialize')
    expect(lean.env).toMatchObject({ ENABLE_TOOL_SEARCH: 'true', CLAUDE_CODE_AUTO_MODE_SERVER: '1' })
  })

  it('leaves out what is locked', () => {
    expect(sessionOptions('lean', { ...kit, locked: ['Bash', 'Write', 'Edit'] }).tools).toEqual(['Read', 'WebSearch', 'ToolSearch'])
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

describe('the session with connections on the PC', () => {
  const links = sessionOptions('links', kit)

  it('begins word for word like the lean one, so that what is cached stays cached', () => {
    const lean = sessionOptions('lean', kit)
    expect(links.systemPrompt).toBe(lean.systemPrompt)
    expect(links.tools).toEqual([...(lean.tools as string[]), 'Skill'])
    expect(links.title).toBe('Ensemble')
    expect(links.env).toMatchObject({ ENABLE_TOOL_SEARCH: 'true', CLAUDE_CODE_AUTO_MODE_SERVER: '1' })
  })

  it('brings connections, plugins and skills, and keeps the costly ones out', () => {
    expect(links.settingSources).toEqual(['user', 'project', 'local'])
    expect(links.mcpServers).toEqual(kit.servers)
    expect(links.strictMcpConfig).toBeUndefined()
    expect(links.plugins).toEqual([{ type: 'local', path: '/p/eins' }])
    expect(links.settings).toEqual({ ...SHORT, enabledPlugins: { 'superpowers@synced': false } })
    expect(links.env).not.toHaveProperty('ENABLE_CLAUDEAI_MCP_SERVERS')
    expect(links.hooks).toBeUndefined()
  })
})

describe('the session with saving switched off', () => {
  it('is what it always was', () => {
    const all = sessionOptions('all', kit)
    expect(all.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: 'SYSTEM\n\nBROWSER FEHLT' })
    expect(all.tools).toBeUndefined()
    expect(all.settings).toBeUndefined()
    expect(all).toMatchObject({ settingSources: ['user', 'project', 'local'], mcpServers: kit.servers, plugins: [{ type: 'local', path: '/p/eins' }], env: { CLAUDE_CODE_AUTO_MODE_SERVER: '1' } })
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
    expect(text).not.toMatch(/Browser|Agent/)
    expect(text).not.toMatch(/\(\)|: ,|undefined/)
  })
})
