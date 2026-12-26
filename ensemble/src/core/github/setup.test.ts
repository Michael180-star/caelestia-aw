import { describe, expect, it } from 'vitest'
import { createGitHub } from './api'
import { FakeGitHub } from './fake'
import { RepoSync } from './sync'
import { storeHost } from '../sync/host'
import { compareStamps, installCloudFiles, newRepoUrl, tokenUrl } from './setup'

describe('setup links', () => {
  it('prefills a private repo and a one-year token that may write contents and open pull requests', () => {
    expect(newRepoUrl()).toBe('https://github.com/new?name=ensemble-daten&visibility=private')
    const url = new URL(tokenUrl('alex/ensemble-daten', Date.parse('2026-12-19T10:00:00Z')))
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ name: 'Ensemble 2026-12-19', expires_in: '366', contents: 'write', pull_requests: 'write', target_name: 'alex' })
    expect(new URL(tokenUrl('', 0)).searchParams.has('target_name')).toBe(false)
  })

  it('compares version stamps by their numbers', () => {
    expect(compareStamps('1 0.2.0', '1 0.10.0')).toBeLessThan(0)
    expect(compareStamps('2 0.1.0', '1 0.9.9')).toBeGreaterThan(0)
    expect(compareStamps('1 0.1.0', '1 0.1.0')).toBe(0)
  })
})

describe('cloud files', () => {
  const install = async (files: Record<string, string>) => {
    const fake = new FakeGitHub(files)
    const gh = createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch })
    await installCloudFiles(gh, new RepoSync(gh, storeHost(), 'main'))
    return fake.files()
  }
  const hook = (settings: string) => JSON.parse(settings).hooks.PostToolUse[0].hooks[0].command

  it('lets every step of a cloud session count as a sign of life', async () => {
    expect(hook((await install({ 'README.md': 'Daten' }))['.claude/settings.json'])).toBe('node "$CLAUDE_PROJECT_DIR/.ensemble/cloud.mjs" beat')
  })

  it('keeps settings of the person and renews its own', async () => {
    const own = '{ "permissions": { "allow": ["Bash(ls)"] } }\n'
    expect((await install({ 'README.md': 'Daten', '.claude/settings.json': own }))['.claude/settings.json']).toBe(own)
    const old = JSON.stringify({ hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'node .ensemble/cloud.mjs beat' }] }] } })
    expect(hook((await install({ 'README.md': 'Daten', '.claude/settings.json': old }))['.claude/settings.json'])).toContain('$CLAUDE_PROJECT_DIR')
  })
})
