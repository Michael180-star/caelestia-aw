import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readdir, rm, symlink, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { sameLogin } from '../../src/core/accounts'
import type { ClaudeLogin, LocalRunRequest, LoginProgress, LoginRef } from '../../src/platform/types'
import { readJson, writeJson } from '../json'

const LOGIN_WAIT = 10 * 60_000
const ANSWER_WAIT = 20_000
const STOP_WAIT = 5_000
const SHARED_DIRS = ['projects', 'plugins', 'tasks', 'todos', 'plans', 'file-history', 'skills', 'agents', 'commands', 'rules', 'output-styles']
const SHARED_IF_THERE = ['agent-memory', 'workflows']
const SHARED_FILES = ['settings.json', 'CLAUDE.md', 'keybindings.json']
const LINK = /https:\/\/\S+\/oauth\/authorize\?\S+(?=\s)/
const FAILED = 'Die Anmeldung ist fehlgeschlagen.'
const CANCELLED = 'Die Anmeldung wurde abgebrochen.'
const UNFINISHED = 'Die Anmeldung wurde nicht abgeschlossen.'

type Env = Record<string, string | undefined>
type Person = Omit<ClaudeLogin, 'source' | 'ended'>
type Answer = Person | 'signed-out' | 'other'

interface Entry extends Person {
  ended: boolean
  dir: string
}

interface Attempt {
  stop(): void
  send(text: string): void
}

interface ClaudeConfig {
  oauthAccount?: { emailAddress?: string; organizationUuid?: string; organizationName?: string }
  mcpServers?: Record<string, McpServerConfig>
  projects?: Record<string, { mcpServers?: Record<string, McpServerConfig>; disabledMcpServers?: string[] }>
}

export interface LoginDeps {
  dir: string
  home(): { dir: string; config: string }
  env(): Env
  binary(): string | null
  install(): Promise<string | null>
  spawn(exe: string, args: string[], env: Env): ChildProcessWithoutNullStreams
  progress(p: LoginProgress): void
  wait?: number
}

async function share(target: string, path: string, type: 'junction' | 'file') {
  if (await lstat(path).catch(() => null)) return
  await symlink(target, path, type).catch(() => (type === 'file' ? copyFile(target, path, constants.COPYFILE_EXCL).catch(() => undefined) : undefined))
}

async function discard(dir: string) {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) if (entry.isSymbolicLink()) await unlink(join(dir, entry.name))
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}

function readAnswer(text: string): Answer | null {
  try {
    const s = JSON.parse(text) as { loggedIn?: boolean; authMethod?: string; email?: string; orgId?: string; orgName?: string; subscriptionType?: string; loginExpiresAt?: string | null }
    if (s.loggedIn === false) return 'signed-out'
    if (!s.loggedIn) return null
    if (s.authMethod !== 'claude.ai' || !s.email) return 'other'
    return { email: s.email, org: s.orgId ?? null, orgName: s.orgName ?? null, plan: s.subscriptionType ?? null, expiresAt: Date.parse(s.loginExpiresAt ?? '') || null }
  } catch {
    return null
  }
}

export class Logins {
  private attempt: Attempt | null = null
  private writing: Promise<unknown> = Promise.resolve()
  private pc: { who: LoginRef; login: ClaudeLogin | null } | null = null

  constructor(private d: LoginDeps) {}

  async login(email: string | null): Promise<ClaudeLogin> {
    this.cancel()
    let stopped = false
    const attempt: Attempt = { stop: () => (stopped = true), send: () => undefined }
    this.attempt = attempt
    const problem = this.d.binary() ? null : await this.d.install()
    const exe = this.d.binary()
    if (problem || !exe) throw new Error(problem ?? FAILED)
    await mkdir(this.d.dir, { recursive: true, mode: 0o700 })
    const dir = await mkdtemp(join(this.d.dir, 'login-'))
    try {
      await this.prepare(dir)
      if (stopped) throw new Error(CANCELLED)
      await this.signIn(attempt, exe, dir, email)
      const who = await this.ask(dir)
      if (!who || typeof who === 'string') throw new Error(FAILED)
      await this.update((list) => [...list.filter((e) => !sameLogin(e, who)), { ...who, ended: false, dir: basename(dir) }])
      return { ...who, ended: false, source: 'ensemble' }
    } catch (e) {
      await discard(dir)
      throw e
    } finally {
      if (this.attempt === attempt) this.attempt = null
    }
  }

  code(text: string): void {
    this.attempt?.send(text)
  }

  cancel(): void {
    this.attempt?.stop()
  }

  async list(check: boolean): Promise<ClaudeLogin[]> {
    if (check) await Promise.all([this.checkOwn(), this.checkPc()])
    const pc = await this.onPc()
    return [...(await this.entries()).map(({ dir: _, ...l }): ClaudeLogin => ({ ...l, source: 'ensemble' })), ...(pc ? [pc] : [])]
  }

  async env(ref: LoginRef): Promise<Record<string, string> | null> {
    const own = (await this.entries()).find((e) => !e.ended && sameLogin(e, ref))
    if (own) {
      const dir = join(this.d.dir, own.dir)
      await this.prepare(dir)
      return { CLAUDE_CONFIG_DIR: dir }
    }
    const pc = await this.onPc()
    return pc && !pc.ended && sameLogin(pc, ref) ? {} : null
  }

  async access({ kind, secret, login }: Pick<LocalRunRequest, 'kind' | 'secret' | 'login'>): Promise<{ env: Record<string, string>; own: boolean } | null> {
    if (kind === 'api') return secret ? { env: { ANTHROPIC_API_KEY: secret }, own: false } : null
    const env = login && (await this.env(login))
    if (env) return { env: { ...env }, own: 'CLAUDE_CONFIG_DIR' in env }
    return secret ? { env: { CLAUDE_CODE_OAUTH_TOKEN: secret }, own: false } : null
  }

  async servers(cwd: string): Promise<Record<string, McpServerConfig>> {
    const config = await readJson<ClaudeConfig>(this.d.home().config)
    const project = config?.projects?.[cwd] ?? config?.projects?.[cwd.replaceAll('\\', '/')]
    const off = new Set(project?.disabledMcpServers)
    return Object.fromEntries(Object.entries({ ...config?.mcpServers, ...project?.mcpServers }).filter(([name]) => !off.has(name)))
  }

  async logout(ref: LoginRef): Promise<void> {
    for (const { dir } of (await this.entries()).filter((e) => sameLogin(e, ref))) {
      await this.command(['auth', 'logout'], join(this.d.dir, dir))
      await this.update((list) => list.filter((e) => e.dir !== dir))
      await discard(join(this.d.dir, dir))
    }
  }

  async clean(): Promise<void> {
    if (!(await readJson(this.index))) return
    const kept = new Set((await this.entries()).map((e) => e.dir))
    for (const name of await readdir(this.d.dir)) if (name.startsWith('login-') && !kept.has(name)) await discard(join(this.d.dir, name))
  }

  private get index() {
    return join(this.d.dir, 'logins.json')
  }

  private async entries(): Promise<Entry[]> {
    const list = await readJson<Entry[]>(this.index)
    return Array.isArray(list) ? list.filter((e) => /^login-\w+$/.test(e.dir)) : []
  }

  private update(change: (list: Entry[]) => Entry[]): Promise<void> {
    const next = this.writing.then(async () => {
      const list = await this.entries()
      const changed = change(list)
      if (JSON.stringify(changed) !== JSON.stringify(list)) await writeJson(this.index, changed)
    })
    this.writing = next.catch(() => undefined)
    return next
  }

  private async prepare(dir: string): Promise<void> {
    const base = this.d.home().dir
    for (const name of SHARED_DIRS) await mkdir(join(base, name), { recursive: true })
    for (const name of [...SHARED_DIRS, ...SHARED_IF_THERE.filter((n) => existsSync(join(base, n)))]) await share(join(base, name), join(dir, name), 'junction')
    for (const name of SHARED_FILES) await share(join(base, name), join(dir, name), 'file')
  }

  private signIn(attempt: Attempt, exe: string, dir: string, email: string | null): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = this.d.spawn(exe, ['auth', 'login', '--claudeai', ...(email ? [`--email=${email}`] : [])], { ...this.d.env(), CLAUDE_CONFIG_DIR: dir })
      let error: string | null = null
      let printed = ''
      let url = ''
      let sent = false
      let killed: ReturnType<typeof setTimeout> | undefined
      const settle = (code: number | null) => {
        clearTimeout(timer)
        clearTimeout(killed)
        if (code === 0 && !error) resolve()
        else reject(new Error(error ?? FAILED))
      }
      const stop = (why: string) => {
        error ??= why
        child.kill()
        killed ??= setTimeout(() => settle(null), STOP_WAIT)
      }
      const timer = setTimeout(() => stop(UNFINISHED), this.d.wait ?? LOGIN_WAIT)
      attempt.stop = () => stop(CANCELLED)
      attempt.send = (text) => {
        sent = true
        child.stdin.write(`${text.trim()}\n`)
      }
      child.stdin.on('error', () => undefined)
      child.stdout.setEncoding('utf8').on('data', (text: string) => {
        if (url) return
        printed += text
        url = LINK.exec(printed)?.[0] ?? ''
        if (url) this.d.progress({ url, wrongCode: false })
      })
      child.stderr.on('data', () => {
        if (sent && url) this.d.progress({ url, wrongCode: true })
        sent = false
      })
      child.on('error', () => settle(null))
      child.on('close', settle)
    })
  }

  private command(args: string[], dir: string | null): Promise<string> {
    const exe = this.d.binary()
    if (!exe) return Promise.resolve('')
    return new Promise((resolve) => {
      const child = this.d.spawn(exe, args, { ...this.d.env(), ...(dir ? { CLAUDE_CONFIG_DIR: dir } : {}) })
      let out = ''
      const timer = setTimeout(() => {
        child.kill()
        done('')
      }, ANSWER_WAIT)
      const done = (text: string) => {
        clearTimeout(timer)
        resolve(text)
      }
      child.stdin.on('error', () => undefined)
      child.stdin.end()
      child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text))
      child.stderr.resume()
      child.on('error', () => done(''))
      child.on('close', () => done(out))
    })
  }

  private async ask(dir: string | null): Promise<Answer | null> {
    return readAnswer(await this.command(['auth', 'status', '--json'], dir))
  }

  private async checkOwn(): Promise<void> {
    const answers = new Map(await Promise.all((await this.entries()).map(async (e) => [e.dir, await this.ask(join(this.d.dir, e.dir))] as const)))
    await this.update((list) =>
      list.map((e) => {
        const answer = answers.get(e.dir)
        if (answer === 'signed-out') return { ...e, ended: true }
        return answer && answer !== 'other' ? { ...answer, ended: false, dir: e.dir } : e
      }),
    )
  }

  private async checkPc(): Promise<void> {
    const who = await this.named()
    if (!who) return
    const answer = await this.ask(null)
    if (!answer) return
    this.pc = { who, login: answer === 'other' ? null : answer === 'signed-out' ? { ...who, ended: true } : { ...answer, ended: false, source: 'pc' } }
  }

  private async onPc(): Promise<ClaudeLogin | null> {
    const who = await this.named()
    return who && this.pc && sameLogin(this.pc.who, who) ? this.pc.login : who
  }

  private async named(): Promise<ClaudeLogin | null> {
    const a = (await readJson<ClaudeConfig>(this.d.home().config))?.oauthAccount
    return a?.emailAddress ? { email: a.emailAddress, org: a.organizationUuid ?? null, orgName: a.organizationName ?? null, plan: null, expiresAt: null, ended: false, source: 'pc' } : null
  }
}
