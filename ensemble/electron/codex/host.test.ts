import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Activity, Approval, UsageSnapshot } from '../../src/core/types'
import { CodexHost, CodexLimit, CodexLogin, type CodexHostDeps, type ExecuteHooks, type ExecuteRequest } from './host'

const FAKE = String.raw`
const fs = require('fs')
const path = require('path')
const readline = require('readline')
const home = process.env.CODEX_HOME
const auth = path.join(home, 'auth.json')
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const log = (m) => fs.appendFileSync(path.join(home, 'log.jsonl'), JSON.stringify(m) + '\n')
const threads = new Set()
const waiting = new Map()
const turns = new Map()
let n = 0
const ask = (method, params) => new Promise((resolve) => { const id = 's' + ++n; waiting.set(id, resolve); send({ id, method, params }) })
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === undefined) { waiting.get(m.id)(m); waiting.delete(m.id); return }
  if (m.id === undefined) return
  log({ method: m.method, params: m.params })
  const reply = (result) => send({ id: m.id, result })
  const fail = (message, code = -32600) => send({ id: m.id, error: { code, message } })
  switch (m.method) {
    case 'initialize': return reply({ userAgent: 'fake', codexHome: home })
    case 'account/read': return reply({ account: fs.existsSync(auth) ? { type: 'chatgpt', email: 'alex@example.test', planType: 'plus' } : null, requiresOpenaiAuth: true })
    case 'account/login/start':
      reply({ type: 'chatgpt', loginId: 'L1', authUrl: 'https://auth.example.test/login' })
      if (!fs.existsSync(path.join(home, 'hang'))) setTimeout(() => { fs.writeFileSync(auth, '{}'); send({ method: 'account/login/completed', params: { loginId: 'L1', success: true, error: null } }) }, 20)
      return
    case 'account/login/cancel': return reply({})
    case 'account/logout': fs.rmSync(auth, { force: true }); return reply({})
    case 'account/rateLimits/read':
      if (!fs.existsSync(auth)) return fail('codex account authentication required to read rate limits')
      return reply({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1900500000 } } })
    case 'thread/start': { const id = 'T' + (threads.size + 1); threads.add(id); return reply({ thread: { id } }) }
    case 'thread/resume': return threads.has(m.params.threadId) ? reply({ thread: { id: m.params.threadId } }) : fail('no rollout found')
    case 'turn/start': return void turn(m, reply)
    case 'turn/interrupt': turns.get(m.params.threadId)(); return reply({})
    default: return fail('unknown ' + m.method, -32601)
  }
})
async function turn(m, reply) {
  const threadId = m.params.threadId
  const task = m.params.input[0].text
  const turnId = 'U' + ++n
  reply({ turn: { id: turnId, status: 'inProgress', error: null } })
  const done = (status, error = null) => send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status, error } } })
  const item = (kind, it) => send({ method: 'item/' + kind, params: { threadId, turnId, item: it } })
  const stopped = new Promise((resolve) => turns.set(threadId, resolve))
  if (task === 'crash') process.exit(3)
  if (task === 'warte') { await stopped; return done('interrupted') }
  if (task === 'aufgebraucht') return done('failed', { message: 'You have hit your usage limit', codexErrorInfo: 'usageLimitExceeded' })
  if (task === 'abgemeldet') return done('failed', { message: 'Your access token could not be refreshed', codexErrorInfo: 'unauthorized' })
  if (task === 'limit') {
    item('completed', { type: 'commandExecution', id: 'c0', command: 'npm install', status: 'completed', exitCode: 0 })
    item('completed', { type: 'fileChange', id: 'f0', status: 'completed', changes: [{ path: '/out/teil.md', kind: { type: 'add' } }] })
    send({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: null } } })
    await stopped
    return done('interrupted')
  }
  if (task === 'knapp') {
    item('completed', { type: 'commandExecution', id: 'c0', command: 'git push', status: 'completed', exitCode: 0 })
    item('completed', { type: 'agentMessage', id: 'm0', text: 'Gepusht.' })
    send({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: { usedPercent: 30, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 91, windowDurationMins: 10080, resetsAt: 1900500000 } } } })
    return done('completed')
  }
  if (task === 'bildschirm') {
    const r = await ask('item/tool/call', { threadId, turnId, callId: 'k2', tool: 'see_screen', arguments: {} })
    item('completed', { type: 'agentMessage', id: 'm2', text: r.result.success ? 'gesehen' : 'verweigert: ' + r.result.contentItems[0].text })
    return done('completed')
  }
  const cmd = { type: 'commandExecution', id: 'c1', command: 'ls', status: 'inProgress' }
  item('started', cmd)
  if (task === 'frag') {
    const answer = await ask('item/commandExecution/requestApproval', { threadId, turnId, itemId: 'c1', command: 'rm -rf build' })
    item('completed', { ...cmd, status: answer.result.decision === 'accept' ? 'completed' : 'declined' })
    item('completed', { type: 'agentMessage', id: 'm1', text: 'Entscheidung: ' + answer.result.decision })
    return done('completed')
  }
  item('completed', { ...cmd, status: 'completed', exitCode: 0 })
  const tool = await ask('item/tool/call', { threadId, turnId, callId: 'k1', tool: 'add_output', arguments: { path: '/out/bericht.md' } })
  item('completed', { type: 'fileChange', id: 'f1', status: 'completed', changes: [{ path: '/out/bericht.md', kind: { type: 'add' } }] })
  item('completed', { type: 'agentMessage', id: 'm1', text: 'Fertig: ' + tool.result.contentItems[0].text })
  done('completed')
}
`

let dir = ''
let script = ''
let host: CodexHost
let opened: string[]
let children: ChildProcess[]
let installed = true

const deps = (over: Partial<CodexHostDeps> = {}): CodexHostDeps => ({
  dir,
  version: '1.0.0',
  pkg: { binary: () => (installed ? { exe: 'codex', pathDir: join(dir, 'bin') } : null), install: async () => ({ state: 'ready', progress: 1, error: null, size: 0 }) },
  spawn: (_exe, args, env) => {
    const child = spawn(process.execPath, [script, ...args], { env, stdio: ['pipe', 'pipe', 'ignore'] })
    children.push(child)
    return child as ChildProcess & { stdin: NonNullable<ChildProcess['stdin']>; stdout: NonNullable<ChildProcess['stdout']> }
  },
  open: async (url) => void opened.push(url),
  ...over,
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ensemble-codex-host-'))
  script = join(dir, 'app-server.cjs')
  await writeFile(script, FAKE)
  opened = []
  children = []
  installed = true
  host = new CodexHost(deps())
})
afterEach(async () => {
  await host.dispose()
  await rm(dir, { recursive: true, force: true })
})

async function calls(account: string) {
  const text = await readFile(join(dir, 'accounts', account, 'log.jsonl'), 'utf8')
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { method: string; params: Record<string, unknown> })
}

function request(over: Partial<ExecuteRequest> = {}): ExecuteRequest {
  return { account: 'acc1', key: 'session-1', task: 'mach', cwd: dir, roots: [join(dir, 'out')], permission: 'auto', reservePct: 10, web: true, browser: null, tools: [{ name: 'add_output', description: 'Ergebnis ablegen', inputSchema: { type: 'object' } }], instructions: 'Du führst aus.', ...over }
}

function hooks(over: Partial<ExecuteHooks> = {}) {
  const seen = { activities: [] as Activity[], tools: [] as unknown[], usage: [] as UsageSnapshot[], approvals: [] as Approval[] }
  const h: ExecuteHooks = {
    signal: new AbortController().signal,
    activity: (a) => void seen.activities.push(a),
    approve: async (a) => (seen.approvals.push(a), true),
    tool: async (name, input) => (seen.tools.push({ name, input }), [{ type: 'text', text: 'abgelegt' }]),
    usage: (s) => void seen.usage.push(s),
    ...over,
  }
  return { h, seen }
}

async function login(account = 'acc1') {
  return host.login(account)
}

describe('CodexHost', () => {
  it('logs in through the browser and reads the account', async () => {
    expect(await host.account('acc1')).toBeNull()
    expect(await login()).toEqual({ email: 'alex@example.test', plan: 'plus' })
    expect(opened).toEqual(['https://auth.example.test/login'])
    expect(await host.account('acc1')).toEqual({ email: 'alex@example.test', plan: 'plus' })
    expect(children).toHaveLength(1)
    expect(children[0].spawnargs.slice(-1)).toEqual(['app-server'])
  })

  it('knows without starting anything which accounts signed in here', async () => {
    expect(await host.signedIn()).toEqual([])
    await login()
    await host.account('acc2')
    expect(await host.signedIn()).toEqual(['acc1'])
    await host.logout('acc1')
    expect(await host.signedIn()).toEqual([])
    expect(children).toHaveLength(2)
  })

  it('gives up a login when it is cancelled', async () => {
    await host.account('acc1')
    await writeFile(join(dir, 'accounts', 'acc1', 'hang'), '')
    const pending = login()
    await new Promise((r) => setTimeout(r, 100))
    host.cancelLogin('acc1')
    await expect(pending).rejects.toThrow('Die Anmeldung wurde abgebrochen.')
    expect((await calls('acc1')).map((c) => c.method)).toContain('account/login/cancel')
  })

  it('reads the limits only for a logged-in account', async () => {
    expect(await host.limits('acc1')).toBeNull()
    await login()
    expect(await host.limits('acc1')).toEqual({
      five_hour: { utilization: 12, resets_at: new Date(1_900_000_000_000).toISOString() },
      seven_day: { utilization: 40, resets_at: new Date(1_900_500_000_000).toISOString() },
    })
  })

  it('reports nothing while Codex is not installed', async () => {
    installed = false
    expect(await host.limits('acc1')).toBeNull()
    expect(await host.account('acc1')).toBeNull()
    await expect(host.execute(request(), hooks().h)).rejects.toThrow('noch nicht eingerichtet')
  })

  it('runs a job, streams the steps, answers tool calls and sums up the result', async () => {
    await login()
    const { h, seen } = hooks()
    const text = await host.execute(request(), h)
    expect(text).toBe('Fertig: abgelegt\n\nGeänderte Dateien: /out/bericht.md')
    expect(seen.tools).toEqual([{ name: 'add_output', input: { path: '/out/bericht.md' } }])
    expect(seen.activities.map((a) => `${a.label}:${a.status}`)).toEqual(['chatgpt.bash:running', 'chatgpt.bash:done', 'chatgpt.edit:done'])
    const log = await calls('acc1')
    const start = log.find((c) => c.method === 'thread/start')!.params
    expect(start).toMatchObject({ cwd: dir, sandbox: 'workspace-write', approvalPolicy: 'never', developerInstructions: 'Du führst aus.', config: { web_search: 'live' } })
    expect(start.dynamicTools).toEqual([{ type: 'function', name: 'add_output', description: 'Ergebnis ablegen', inputSchema: { type: 'object' } }])
    expect(log.find((c) => c.method === 'turn/start')!.params).toMatchObject({
      input: [{ type: 'text', text: 'mach', text_elements: [] }],
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'workspaceWrite', writableRoots: [join(dir, 'out')], networkAccess: true },
    })
  })

  it('keeps one thread per session and gives the browser to Codex', async () => {
    await login()
    const browser = { command: '/usr/bin/electron', args: ['cli.js', '--headless'], env: { ELECTRON_RUN_AS_NODE: '1' } }
    await host.execute(request({ browser }), hooks().h)
    await host.execute(request({ browser }), hooks().h)
    await host.execute(request({ key: 'session-2' }), hooks().h)
    const log = await calls('acc1')
    const starts = log.filter((c) => c.method === 'thread/start')
    expect(starts).toHaveLength(2)
    expect(starts[0].params.config).toMatchObject({
      'mcp_servers.browser.command': '/usr/bin/electron',
      'mcp_servers.browser.args': ['cli.js', '--headless'],
      'mcp_servers.browser.env': { ELECTRON_RUN_AS_NODE: '1' },
      'mcp_servers.browser.disabled_tools': ['browser_run_code_unsafe'],
    })
    expect(log.filter((c) => c.method === 'turn/start').map((c) => c.params.threadId)).toEqual(['T1', 'T1', 'T2'])
  })

  it('keeps the browser away from Codex when risky steps need a yes', async () => {
    await login()
    const browser = { command: '/usr/bin/electron', args: ['cli.js'], env: {} }
    await host.execute(request({ browser, permission: 'ask-risky' }), hooks().h)
    const start = (await calls('acc1')).find((c) => c.method === 'thread/start')!.params
    expect(Object.keys(start.config as object).filter((k) => k.startsWith('mcp_servers.'))).toEqual([])
  })

  it('starts a fresh thread when the settings or tools of a session change', async () => {
    await login()
    const screen = { name: 'see_screen', description: 'Bildschirm', inputSchema: { type: 'object' } }
    await host.execute(request(), hooks().h)
    await host.execute(request(), hooks().h)
    await host.execute(request({ web: false }), hooks().h)
    await host.execute(request({ web: false, tools: [...request().tools, screen] }), hooks().h)
    const log = await calls('acc1')
    expect(log.filter((c) => c.method === 'turn/start').map((c) => c.params.threadId)).toEqual(['T1', 'T1', 'T2', 'T3'])
    expect(log.filter((c) => c.method === 'thread/start')[1].params.config).toMatchObject({ web_search: 'disabled' })
    expect(log.filter((c) => c.method === 'thread/unsubscribe').map((c) => c.params.threadId)).toEqual(['T1', 'T2'])
  })

  it('refuses a tool this job does not offer', async () => {
    await login()
    const { h, seen } = hooks()
    expect(await host.execute(request({ task: 'bildschirm' }), h)).toContain('verweigert: ')
    expect(seen.tools).toEqual([])
  })

  it('stops at the limit Ensemble may use and says when it resets', async () => {
    await login()
    const { h, seen } = hooks()
    const err = await host.execute(request({ task: 'limit' }), h).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CodexLimit)
    expect((err as CodexLimit).resetsAt).toBe(1_900_000_000_000)
    expect((err as CodexLimit).done).toBe('Ausgeführt: npm install\nGeänderte Dateien: /out/teil.md')
    expect(seen.usage).toEqual([{ five_hour: { utilization: 100, resets_at: new Date(1_900_000_000_000).toISOString() } }])
    expect((await calls('acc1')).map((c) => c.method)).toContain('turn/interrupt')
  })

  it('keeps a job that reached the reserve in its last step and takes no new one', async () => {
    await login()
    const { h, seen } = hooks()
    expect(await host.execute(request({ task: 'knapp' }), h)).toBe('Gepusht.')
    expect(seen.usage).toHaveLength(1)
    const err = await host.execute(request({ key: 'session-2' }), hooks().h).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CodexLimit)
    expect((err as CodexLimit).resetsAt).toBe(1_900_500_000_000)
    expect((await calls('acc1')).filter((c) => c.method === 'turn/start')).toHaveLength(1)
  })

  it('turns a used-up plan into a limit', async () => {
    await login()
    await expect(host.execute(request({ task: 'aufgebraucht' }), hooks().h)).rejects.toBeInstanceOf(CodexLimit)
  })

  it('says so when the ChatGPT login is gone', async () => {
    await expect(host.execute(request(), hooks().h)).rejects.toBeInstanceOf(CodexLogin)
    await login()
    await expect(host.execute(request({ task: 'abgemeldet' }), hooks().h)).rejects.toBeInstanceOf(CodexLogin)
  })

  it('interrupts the turn when the run is stopped', async () => {
    await login()
    const stop = new AbortController()
    const pending = host.execute(request({ task: 'warte' }), hooks({ signal: stop.signal }).h)
    await new Promise((r) => setTimeout(r, 100))
    stop.abort()
    await expect(pending).rejects.toThrow('abgebrochen')
  })

  it('asks the human before a risky step and passes the answer on', async () => {
    await login()
    const { h, seen } = hooks({ approve: async () => false })
    const text = await host.execute(request({ task: 'frag', permission: 'ask-risky' }), h)
    expect(text).toContain('Entscheidung: decline')
    const turn = (await calls('acc1')).find((c) => c.method === 'turn/start')!.params
    expect(turn).toMatchObject({ approvalPolicy: 'on-request', sandboxPolicy: { type: 'readOnly', networkAccess: false } })
    const allowed = hooks()
    expect(await host.execute(request({ task: 'frag', permission: 'ask-risky', key: 'other' }), allowed.h)).toContain('Entscheidung: accept')
    expect(allowed.seen.approvals[0]).toMatchObject({ tool: 'Bash', label: 'chatgpt.bash', target: 'rm -rf build', state: 'pending' })
    expect(seen.activities.at(-1)).toMatchObject({ label: 'chatgpt.bash', status: 'error' })
  })

  it('does not work with „Immer fragen“', async () => {
    await expect(host.execute(request({ permission: 'ask-always' }), hooks().h)).rejects.toThrow('Immer fragen')
  })

  it('fails a running job when Codex quits and starts fresh afterwards', async () => {
    await login()
    await expect(host.execute(request({ task: 'crash' }), hooks().h)).rejects.toThrow('ChatGPT wurde beendet.')
    expect(await host.account('acc1')).toEqual({ email: 'alex@example.test', plan: 'plus' })
    expect(children).toHaveLength(2)
  })

  it('never lets the idle timer of a crashed Codex stop the next one', async () => {
    host = new CodexHost(deps({ idle: 200 }))
    await login()
    await expect(host.execute(request({ task: 'crash' }), hooks().h)).rejects.toThrow('ChatGPT wurde beendet.')
    const stop = new AbortController()
    const pending = host.execute(request({ task: 'warte' }), hooks({ signal: stop.signal }).h)
    await new Promise((r) => setTimeout(r, 500))
    stop.abort()
    await expect(pending).rejects.toThrow('abgebrochen')
  })

  it('logs out and forgets the account folder', async () => {
    await login()
    await host.forget('acc1')
    expect(existsSync(join(dir, 'accounts', 'acc1'))).toBe(false)
    expect(await host.account('acc1')).toBeNull()
  })
})
