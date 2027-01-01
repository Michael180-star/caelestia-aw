import { describe, expect, it } from 'vitest'
import { createGitHub } from './api'
import { FakeGitHub } from './fake'
import { RepoSync } from './sync'
import { storeHost } from '../sync/host'
import { AGENTS, SETTINGS_FILE, settingsFor } from '../cloud/gear'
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

  it('brings along everything the worker loads and the agents its settings name', async () => {
    const files = await install({ 'README.md': 'Daten' })
    const loaded = Object.entries(files).flatMap(([path, text]) => (path.endsWith('.mjs') ? [...text.matchAll(/(?:from |import\()'\.\/(\w+\.mjs)'/g)].map((m) => `.ensemble/${m[1]}`) : []))
    expect(new Set(loaded)).toEqual(new Set(['run', 'hooks', 'plan', 'team', 'page'].map((name) => `.ensemble/${name}.mjs`)))
    for (const path of [...loaded, '.ensemble/cloud.mjs', '.ensemble/LERNEN.md', '.ensemble/tools.json', ...Object.keys(AGENTS)]) expect(files[path]).toBeTruthy()
    expect(files[SETTINGS_FILE]).toBe(settingsFor('lean'))
    expect(files['.ensemble/CLOUD.md']).toContain('.ensemble/ABLAUF.md')
    expect(files['.ensemble/ABLAUF.md']).toContain('cloud.mjs start')
  })

  it('keeps settings of the person and the gear of a run, and renews its own from an older version', async () => {
    const own = '{ "permissions": { "allow": ["Bash(ls)"] } }\n'
    expect((await install({ 'README.md': 'Daten', [SETTINGS_FILE]: own }))[SETTINGS_FILE]).toBe(own)
    expect((await install({ 'README.md': 'Daten', [SETTINGS_FILE]: settingsFor('links') }))[SETTINGS_FILE]).toBe(settingsFor('links'))
    for (const command of ['node .ensemble/cloud.mjs beat', 'node "$CLAUDE_PROJECT_DIR/.ensemble/cloud.mjs" beat', 'node "$CLAUDE_PROJECT_DIR/.ensemble/cloud.mjs" hook tool']) {
      const old = JSON.stringify({ hooks: { PostToolUse: [{ hooks: [{ type: 'command', command }] }] } })
      expect((await install({ 'README.md': 'Daten', [SETTINGS_FILE]: old }))[SETTINGS_FILE]).toBe(settingsFor('lean'))
    }
  })

  it('leaves the files of a newer version alone', async () => {
    const files = await install({ '.ensemble/VERSION': '1 99.0.0\n', '.ensemble/cloud.mjs': 'neuer' })
    expect(files).toEqual({ '.ensemble/VERSION': '1 99.0.0\n', '.ensemble/cloud.mjs': 'neuer' })
  })
})
