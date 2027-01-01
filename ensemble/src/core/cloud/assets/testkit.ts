import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { vi } from 'vitest'
import pageCode from 'virtual:cloud-page'
import planCode from 'virtual:cloud-plan'
import teamCode from 'virtual:cloud-team'
import { TOOL_SPECS } from '../../toolSpecs'

const SCRIPTS = Object.fromEntries(['cloud', 'hooks', 'run'].map((name) => [`.ensemble/${name}.mjs`, readFileSync(new URL(`./${name}.mjs`, import.meta.url), 'utf8')]))
const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@localhost', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@localhost' }

const GH = `#!/usr/bin/env node
const { readFileSync, writeFileSync, existsSync } = require('node:fs')
const file = require('node:path').join(__dirname, '..', 'gh.json')
const world = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { pulls: [], comments: {}, refuse: false }
const args = process.argv.slice(2)
const path = args.find((a) => a.startsWith('repos/')).replace(/^repos\\/[^/]+\\/origin\\//, '')
const method = args[args.indexOf('-X') + 1]
const body = args.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null
const reply = (value) => (writeFileSync(file, JSON.stringify(world)), console.log(JSON.stringify(value)))
if (world.refuse) {
  console.error('gh: Resource not accessible by integration (HTTP 403)')
  process.exit(1)
}
if (method === 'POST' && path === 'pulls') reply({ number: world.pulls.push({ ...body, state: 'open' }), html_url: 'https://github.test/pull/' + world.pulls.length })
else if (method === 'PATCH') reply(Object.assign(world.pulls[path.split('/')[1] - 1], body))
else reply(world.comments[path.split('/')[1]] ?? [])
`

export interface GhWorld {
  pulls: { title: string; body: string; head: string; base: string; state: string }[]
  comments: Record<string, { id: number; body: string; user: { type: string }; created_at: string }[]>
  refuse: boolean
}

export type Files = Record<string, string | Uint8Array>

export function git(cwd: string, ...args: string[]): string {
  const res = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`)
  return res.stdout.trim()
}

function put(root: string, files: Files): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

// Jeder Aufruf startet echte Programme, auf einem beschäftigten Rechner reichen die üblichen fünf Sekunden nicht.
export function cloudWorld(files: Files) {
  vi.setConfig({ testTimeout: 20_000 })
  const root = mkdtempSync(join(tmpdir(), 'ensemble-cloud-'))
  const [origin, device, session, state, bin] = ['origin.git', 'device', 'session', 'tmp', 'bin'].map((name) => join(root, name))
  mkdirSync(state)
  mkdirSync(bin)
  writeFileSync(join(bin, 'gh'), GH, { mode: 0o755 })
  const env: NodeJS.ProcessEnv = { ...ENV, ENSEMBLE_TMP: state, ENSEMBLE_BIN: bin, PATH: `${bin}${delimiter}${process.env.PATH}`, ENSEMBLE_POLL_MS: '50', ENSEMBLE_WAIT_MS: '15000', ENSEMBLE_BEAT_MS: '60000' }

  const deviceWrite = (changes: Files) => {
    if (git(device, 'ls-remote', 'origin', 'main')) git(device, 'pull', '-q', 'origin', 'main')
    put(device, changes)
    git(device, 'add', '-A')
    git(device, 'commit', '-q', '-m', 'ensemble: cloud')
    git(device, 'push', '-q', 'origin', 'main')
  }

  const cloud = (...args: string[]): { out: string; code: number | null } => {
    const res = spawnSync('node', ['.ensemble/cloud.mjs', ...args], { cwd: session, env, encoding: 'utf8' })
    return { out: res.stdout + res.stderr, code: res.status }
  }

  const run = (args: string[], input = '', extra: NodeJS.ProcessEnv = {}) =>
    new Promise<string>((resolve) => {
      const child = spawn('node', ['.ensemble/cloud.mjs', ...args], { cwd: session, env: { ...env, ...extra } })
      let out = ''
      child.stdout.on('data', (d: Buffer) => (out += d.toString()))
      child.stderr.on('data', (d: Buffer) => (out += d.toString()))
      child.on('close', () => resolve(out))
      child.stdin.on('error', () => undefined)
      child.stdin.end(input)
    })

  const file = join(root, 'gh.json')
  const github = (): GhWorld => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as GhWorld) : { pulls: [], comments: {}, refuse: false })
  const change = (update: (w: GhWorld) => void) => {
    const w = github()
    update(w)
    writeFileSync(file, JSON.stringify(w))
  }

  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  spawnSync('git', ['clone', '-q', origin, device], { env: ENV })
  git(device, 'checkout', '-q', '-b', 'main')
  deviceWrite({ ...SCRIPTS, '.ensemble/page.mjs': pageCode, '.ensemble/plan.mjs': planCode, '.ensemble/team.mjs': teamCode, '.ensemble/tools.json': JSON.stringify(TOOL_SPECS), ...files })
  spawnSync('git', ['clone', '-q', origin, session], { env: ENV })

  return {
    root,
    origin,
    device,
    session,
    env,
    deviceWrite,
    sessionWrite: (changes: Files) => put(session, changes),
    cloud,
    run,
    github,
    change,
    branchFile: (path: string, id: string) => git(origin, 'show', `claude/ensemble-${id}:${path}`),
    has: (path: string, id: string) => spawnSync('git', ['cat-file', '-e', `claude/ensemble-${id}:${path}`], { cwd: origin }).status === 0,
    says: (pull: number, body: string) => change((w) => (w.comments[pull] = [...(w.comments[pull] ?? []), { id: Date.now(), body, user: { type: 'User' }, created_at: new Date().toISOString() }])),
    close: () => rmSync(root, { recursive: true, force: true }),
  }
}

export type World = ReturnType<typeof cloudWorld>
export type HookOut = { decision?: string; reason?: string; continue?: boolean; hookSpecificOutput?: { hookEventName: string; additionalContext: string } }

let clock = Date.now()

export const info = (run: string, over: Record<string, unknown> = {}) => ({ [`cloud/runs/${run}.json`]: JSON.stringify({ run, account: 'acc1', device: 'phone', firedAt: Date.now(), keepAliveMin: 0.005, ...over }) })
export const job = (id: string, over: Record<string, unknown> = {}) => JSON.stringify({ id, kind: 'chat', title: '', prompt: `Prompt ${id}`, system: 'SYSTEM-A', threadId: 'main', origin: 'phone', createdAt: clock++, ...over })
export const task = (id: string, over: Record<string, unknown> = {}) => job(id, { kind: 'task', title: 'Wetter', taskId: 't1', ...over })

export class Session {
  readonly tmp: string
  readonly log: string
  private n = 0

  constructor(
    private w: World,
    readonly id: string,
    private extra: NodeJS.ProcessEnv = {},
  ) {
    this.tmp = join(w.root, `tmp-${id}`)
    this.log = join(this.tmp, 'sitzung.jsonl')
    mkdirSync(this.tmp)
    writeFileSync(this.log, '')
  }

  private get env(): NodeJS.ProcessEnv {
    return { ENSEMBLE_TMP: this.tmp, CLAUDE_PROJECT_DIR: this.w.session, CLAUDE_CODE_STOP_HOOK_BLOCK_CAP: '100', ENSEMBLE_FIRST_MS: '1200', ENSEMBLE_LOOK_MS: '1', ENSEMBLE_STEP_MS: '1', ...this.extra }
  }

  async hook(args: string[], input: object): Promise<HookOut | null> {
    const out = await this.w.run(['hook', ...args], JSON.stringify({ session_id: 's1', transcript_path: this.log, cwd: this.w.session, ...input }), this.env)
    return out.trim() ? (JSON.parse(out) as HookOut) : null
  }

  async parts(what: 'prompt' | 'compact', input: object): Promise<string[]> {
    const outs = await Promise.all([1, 2, 3, 4].map((n) => this.hook([what, String(n)], input)))
    const first = outs[0]
    if (first?.decision) return [`${first.decision}: ${first.reason}`, ...outs.slice(1).map((o) => JSON.stringify(o))]
    return outs.flatMap((o) => (o ? [o.hookSpecificOutput!.additionalContext] : []))
  }

  prompt(text = `Du bist der Cloud-Arbeiter.\n<routine-fire-payload>lauf=${this.id} zweig=main</routine-fire-payload>`) {
    return this.parts('prompt', { hook_event_name: 'UserPromptSubmit', prompt: text })
  }

  say(text: string, usage = { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 30 }, blocks = 1) {
    const id = `msg_${++this.n}`
    for (let i = 0; i < blocks; i++) appendFileSync(this.log, `${JSON.stringify({ type: 'assistant', message: { id, role: 'assistant', content: i ? [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] : [{ type: 'text', text }], usage } })}\n`)
  }

  tool(name: string, input: Record<string, unknown>) {
    return this.hook(['tool'], { hook_event_name: 'PostToolUse', tool_name: name, tool_input: input, tool_response: {} })
  }

  stop(answer: string, over: Record<string, unknown> = {}) {
    if (answer) this.say(answer)
    return this.hook(['stop'], { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: answer, background_tasks: [], ...over })
  }

  cloud(...args: string[]) {
    return this.w.run(args, '', this.env)
  }

  alive() {
    return JSON.parse(this.w.branchFile('alive.json', this.id)) as Record<string, unknown>
  }

  result(id: string) {
    return JSON.parse(this.w.branchFile(`out/${id}/result.json`, this.id)) as Record<string, unknown>
  }

  steps(id: string) {
    const files = git(this.w.origin, 'ls-tree', '-r', '--name-only', `claude/ensemble-${this.id}`, '--', `progress/${id}/`).split('\n').filter(Boolean)
    return files.sort((a, b) => parseInt(a.split('/')[2]) - parseInt(b.split('/')[2])).map((path) => (JSON.parse(this.w.branchFile(path, this.id)) as { text: string }).text)
  }
}

export async function openRun(w: World, id: string, jobs: Record<string, string>, extra: NodeJS.ProcessEnv = {}) {
  w.deviceWrite({ ...info(id), ...Object.fromEntries(Object.entries(jobs).map(([name, text]) => [`cloud/inbox/${id}/${name}.json`, text])) })
  const s = new Session(w, id, extra)
  return { s, parts: await s.prompt() }
}

export const note = (w: World, run: string, id: string, n: number, text: string) => w.deviceWrite({ [`cloud/inbox/${run}/${id}.note-${n}.json`]: JSON.stringify({ text, at: n }) })
