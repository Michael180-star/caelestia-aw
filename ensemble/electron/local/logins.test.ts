import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Logins, type LoginDeps } from './logins'

const FAKE = String.raw`
const fs = require('fs')
const path = require('path')
const world = process.env.FAKE_WORLD
const mode = JSON.parse(fs.readFileSync(path.join(world, 'mode.json'), 'utf8'))
const own = process.env.CLAUDE_CONFIG_DIR
const dir = own ?? path.join(world, 'home', '.claude')
const config = own ? path.join(own, '.claude.json') : path.join(world, 'home', '.claude.json')
const args = process.argv.slice(2)
const file = path.join(dir, '.credentials.json')
fs.appendFileSync(path.join(world, 'calls.txt'), args.join(' ') + (own ? '' : ' (pc)') + '\n')
const email = mode.email ?? (args.find((a) => a.startsWith('--email=')) ?? '--email=alex@example.test').slice(8)
const store = () => {
  fs.writeFileSync(file, JSON.stringify({ secret: 'geheim', email }))
  fs.writeFileSync(config, JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: 'org-' + email, organizationName: 'Privat' } }))
  console.log('Login successful.')
  process.exit(0)
}
const command = args.slice(0, 2).join(' ')
if (command === 'auth login') {
  console.log("Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.ai/oauth/authorize?code=true&login_hint=" + encodeURIComponent(email) + '\n')
  process.stdout.write('Paste code here if prompted > ')
  if (mode.login === 'refuse') { console.error("Couldn't log in: No authorization code received"); process.exit(1) }
  if (mode.login === 'hang') process.stdin.on('data', (d) => (String(d) === 'richtig#ganz\n' ? store() : console.error("That doesn't look like the full code. Copy all of it.")))
  else setTimeout(store, 20)
} else if (command === 'auth status') {
  if (mode.status === 'garbage') { console.log('Segmentation fault'); process.exit(139) }
  if (mode.status === 'apikey') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'api_key' })); process.exit(0) }
  const c = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  if (!c || mode.ended === c.email) { console.log(JSON.stringify({ loggedIn: false, authMethod: 'none', loginExpiresAt: null })); process.exit(1) }
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: c.email, orgId: 'org-' + c.email, orgName: 'Privat', subscriptionType: 'max', loginExpiresAt: '2027-01-22T00:00:00.000Z' }))
} else if (command === 'auth logout') {
  fs.rmSync(file, { force: true })
}
`

const alex = { email: 'alex@example.test', org: 'org-alex@example.test' }
const known = { ...alex, orgName: 'Privat', plan: 'max', expiresAt: Date.parse('2027-01-22T00:00:00.000Z'), ended: false }

let world = ''
let home = ''
let logins: Logins
let progress: { url: string; wrongCode: boolean }[]
let children: ChildProcess[]
let installed = true

const mode = (m: Record<string, unknown>) => writeFile(join(world, 'mode.json'), JSON.stringify(m))
const calls = () => (existsSync(join(world, 'calls.txt')) ? readFileSync(join(world, 'calls.txt'), 'utf8').trim().split('\n') : [])
const folders = () => (existsSync(join(world, 'logins')) ? readdirSync(join(world, 'logins')).filter((n) => n.startsWith('login-')) : [])
const folder = async () => (await logins.env(alex))?.CLAUDE_CONFIG_DIR ?? ''

const deps = (over: Partial<LoginDeps> = {}): LoginDeps => ({
  dir: join(world, 'logins'),
  home: () => ({ dir: join(home, '.claude'), config: join(home, '.claude.json') }),
  env: () => ({ PATH: process.env.PATH, FAKE_WORLD: world }),
  binary: () => (installed ? join(world, 'claude.cjs') : null),
  install: async () => ((installed = true), null),
  spawn: (exe, args, env) => {
    const child = spawn(process.execPath, [exe, ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] })
    children.push(child)
    return child as ChildProcessWithoutNullStreams
  },
  progress: (p) => void progress.push(p),
  ...over,
})

async function signedInOnPc(email: string) {
  await mkdir(join(home, '.claude'), { recursive: true })
  await writeFile(join(home, '.claude', '.credentials.json'), JSON.stringify({ email }))
  await writeFile(join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: `org-${email}`, organizationName: 'Privat' } }))
}

beforeEach(async () => {
  world = await mkdtemp(join(tmpdir(), 'ensemble-logins-'))
  home = join(world, 'home')
  await mkdir(home)
  await writeFile(join(world, 'claude.cjs'), FAKE)
  await mode({})
  installed = true
  progress = []
  children = []
  logins = new Logins(deps())
})

afterEach(async () => {
  logins.cancel()
  for (const c of children) if (c.exitCode === null) c.kill()
  await rm(world, { recursive: true, force: true })
})

describe('logins', () => {
  it('signs in with the e-mail in a folder of its own and remembers who it is, not how', async () => {
    expect(await logins.login('alex@example.test')).toEqual({ ...known, source: 'ensemble' })
    expect(calls()[0]).toBe('auth login --claudeai --email=alex@example.test')
    const dir = await folder()
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(await new Logins(deps()).list(false)).toEqual([{ ...known, source: 'ensemble' }])
    expect(await readFile(join(world, 'logins', 'logins.json'), 'utf8')).not.toContain('geheim')
    expect(statSync(join(world, 'logins', 'logins.json')).mode & 0o777).toBe(0o600)
  })

  it('installs Claude Code first when it is missing, and says why when that fails', async () => {
    installed = false
    expect(await logins.login('alex@example.test')).toMatchObject(alex)
    installed = false
    await expect(new Logins(deps({ install: async () => 'Download fehlgeschlagen (503)' })).login(null)).rejects.toThrow('Download fehlgeschlagen (503)')
  })

  it('keeps several people apart', async () => {
    await logins.login('alex@example.test')
    await logins.login('mia@example.test')
    expect((await logins.list(true)).map((l) => [l.email, l.ended])).toEqual([
      ['alex@example.test', false],
      ['mia@example.test', false],
    ])
    expect(await folder()).not.toBe((await logins.env({ email: 'MIA@example.test', org: null }))!.CLAUDE_CONFIG_DIR)
    expect(await logins.env({ email: 'zoe@example.test', org: null })).toBeNull()
  })

  it('a new sign-in takes over, and the old folder goes at the next start without touching what it links to', async () => {
    await logins.login('alex@example.test')
    const old = await folder()
    await writeFile(join(home, '.claude', 'skills', 'mein.md'), 'Skill')
    await logins.login('alex@example.test')
    expect(await folder()).not.toBe(old)
    expect(existsSync(old)).toBe(true)
    await new Logins(deps()).clean()
    expect(folders()).toEqual([(await folder()).split('/').pop()])
    expect(await readFile(join(home, '.claude', 'skills', 'mein.md'), 'utf8')).toBe('Skill')
  })

  it('a sign-in that is refused, cancelled or never finished leaves the login from before in place', async () => {
    await logins.login('alex@example.test')
    const before = await folder()
    await mode({ login: 'refuse' })
    await expect(logins.login('alex@example.test')).rejects.toThrow('Die Anmeldung ist fehlgeschlagen.')
    await mode({ login: 'hang' })
    const cancelled = logins.login('alex@example.test')
    setTimeout(() => logins.cancel(), 150)
    await expect(cancelled).rejects.toThrow('Die Anmeldung wurde abgebrochen.')
    await expect(new Logins(deps({ wait: 150 })).login('alex@example.test')).rejects.toThrow('Die Anmeldung wurde nicht abgeschlossen.')
    expect(await folder()).toBe(before)
    expect(folders()).toHaveLength(1)
    await vi.waitFor(() => expect(children.every((c) => c.exitCode !== null || c.signalCode !== null)).toBe(true))
  })

  it('takes the code by hand when the browser did not open', async () => {
    await mode({ login: 'hang' })
    const done = logins.login('alex@example.test')
    await vi.waitFor(() => expect(progress).toHaveLength(1))
    expect(progress[0]).toEqual({ url: 'https://claude.ai/oauth/authorize?code=true&login_hint=alex%40example.test', wrongCode: false })
    logins.code('zu kurz')
    await vi.waitFor(() => expect(progress[1]).toEqual({ url: progress[0].url, wrongCode: true }))
    logins.code(' richtig#ganz\n')
    expect(await done).toMatchObject(alex)
  })

  it('reports a login that has ended, and keeps believing in one when the answer is unclear', async () => {
    await logins.login('alex@example.test')
    await mode({ status: 'garbage' })
    expect(await logins.list(true)).toEqual([{ ...known, source: 'ensemble' }])
    await mode({ ended: 'alex@example.test' })
    expect(await logins.list(true)).toEqual([{ ...known, ended: true, source: 'ensemble' }])
    expect(await logins.env(alex)).toBeNull()
    expect(await new Logins(deps()).list(false)).toMatchObject([{ email: 'alex@example.test', ended: true }])
  })

  it('knows the login of Claude Code on this PC and uses it only when it has none of its own', async () => {
    expect(await logins.list(true)).toEqual([])
    expect(calls()).toEqual([])
    await signedInOnPc('alex@example.test')
    expect(await logins.list(false)).toEqual([{ ...known, plan: null, expiresAt: null, source: 'pc' }])
    expect(calls()).toEqual([])
    expect(await logins.list(true)).toEqual([{ ...known, source: 'pc' }])
    expect(await logins.list(false)).toEqual([{ ...known, source: 'pc' }])
    expect(await logins.env(alex)).toEqual({})
    await logins.login('alex@example.test')
    expect((await logins.list(true)).map((l) => l.source)).toEqual(['ensemble', 'pc'])
    expect((await logins.env(alex))?.CLAUDE_CONFIG_DIR).toBeTruthy()
    await mode({ ended: 'alex@example.test' })
    expect((await logins.list(true)).map((l) => l.ended)).toEqual([true, true])
    expect(await logins.env(alex)).toBeNull()
  })

  it('an API key in Claude Code is not a login', async () => {
    await signedInOnPc('alex@example.test')
    await mode({ status: 'apikey' })
    expect(await logins.list(true)).toEqual([])
    expect(await logins.env(alex)).toBeNull()
  })

  it('shares sessions, settings and extensions with Claude Code on this PC, but never the credentials', async () => {
    await signedInOnPc('mia@example.test')
    await writeFile(join(home, '.claude', 'settings.json'), '{"a":1}')
    await logins.login('alex@example.test')
    const dir = await folder()
    for (const name of ['projects', 'plugins', 'skills', 'agents', 'commands', 'settings.json', 'CLAUDE.md']) expect(lstatSync(join(dir, name)).isSymbolicLink()).toBe(true)
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).toBe('{"a":1}')
    await writeFile(join(dir, 'projects', 'sitzung.jsonl'), 'x')
    expect(existsSync(join(home, '.claude', 'projects', 'sitzung.jsonl'))).toBe(true)
    expect(lstatSync(join(dir, '.credentials.json')).isSymbolicLink()).toBe(false)
    expect(await readFile(join(home, '.claude', '.credentials.json'), 'utf8')).toContain('mia@')
    await rm(join(dir, 'skills'))
    expect(await folder()).toBe(dir)
    expect(lstatSync(join(dir, 'skills')).isSymbolicLink()).toBe(true)
  })

  it('signing out removes only this login', async () => {
    await signedInOnPc('alex@example.test')
    await logins.login('alex@example.test')
    await logins.login('mia@example.test')
    await logins.logout(alex)
    expect((await logins.list(true)).map((l) => [l.email, l.source])).toEqual([
      ['mia@example.test', 'ensemble'],
      ['alex@example.test', 'pc'],
    ])
    expect(folders()).toHaveLength(1)
    expect(calls().filter((c) => c.includes('logout'))).toEqual(['auth logout'])
    await logins.logout(alex)
  })

  it('works with its own login first, then with Claude Code on this PC, then with the saved token', async () => {
    const access = (over: Partial<Parameters<Logins['access']>[0]> = {}) => logins.access({ kind: 'subscription', secret: 'sk-ant-oat01-x', login: alex, ...over })
    const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-x' }, own: false }
    expect(await access({ secret: null })).toBeNull()
    expect(await access()).toEqual(token)
    expect(await access({ login: null })).toEqual(token)
    await signedInOnPc('alex@example.test')
    expect(await access()).toEqual({ env: {}, own: false })
    await logins.login('alex@example.test')
    expect(await access()).toEqual({ env: { CLAUDE_CONFIG_DIR: await folder() }, own: true })
    await mode({ ended: 'alex@example.test' })
    await logins.list(true)
    expect(await access()).toEqual(token)
    expect(await access({ kind: 'api', secret: 'sk-ant-api03-x' })).toEqual({ env: { ANTHROPIC_API_KEY: 'sk-ant-api03-x' }, own: false })
    expect(await access({ kind: 'api', secret: null })).toBeNull()
  })

  it('passes the connectors of Claude Code along, except the ones turned off for the folder', async () => {
    await writeFile(
      join(home, '.claude.json'),
      JSON.stringify({ mcpServers: { a: { command: 'a' }, b: { command: 'b' } }, projects: { '/arbeit': { mcpServers: { c: { type: 'http', url: 'https://c.example.test' } }, disabledMcpServers: ['b'] } } }),
    )
    expect(await logins.servers('/arbeit')).toEqual({ a: { command: 'a' }, c: { type: 'http', url: 'https://c.example.test' } })
    expect(Object.keys(await logins.servers('/sonst'))).toEqual(['a', 'b'])
    await rm(join(home, '.claude.json'))
    expect(await logins.servers('/arbeit')).toEqual({})
  })
})
