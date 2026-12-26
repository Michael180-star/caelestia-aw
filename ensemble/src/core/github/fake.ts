import { createHash } from 'node:crypto'
import { fromBase64, toBase64, utf8 } from '../base64'

interface Entry {
  name: string
  mode: string
  type: 'blob' | 'tree'
  sha: string
}

interface Commit {
  tree: string
  parents: string[]
  message: string
  date: number
}

interface Pull {
  number: number
  title: string
  body: string
  head: string
  base: string
  state: 'open' | 'closed'
  comments: { id: number; body: string; user: { login: string; type: 'User' | 'Bot' }; created_at: string }[]
}

type Flat = Map<string, { sha: string; mode: string }>

export interface FakeFailure {
  method: string
  path: RegExp
  status: number
  message?: string
  headers?: Record<string, string>
  times?: number
}

const sha1 = (data: Uint8Array | string) => createHash('sha1').update(data).digest('hex')
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function drop(flat: Flat, path: string): void {
  for (const p of [...flat.keys()]) if (p === path || p.startsWith(`${path}/`)) flat.delete(p)
}

function reply(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  const text = body instanceof Uint8Array ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body)
  return new Response(status === 204 || status === 304 ? null : text, { status, headers: { 'content-type': 'application/json', ...headers } })
}

export class FakeGitHub {
  readonly token = 'test-token'
  isPrivate = true
  defaultBranch = 'main'
  refs = new Map<string, string>()
  calls: { method: string; path: string; status: number }[] = []
  failures: FakeFailure[] = []
  pulls: Pull[] = []
  pullRights = true
  beforeWrite: ((method: string, path: string) => void) | null = null
  clock = () => Date.now()
  private blobs = new Map<string, Uint8Array>()
  private trees = new Map<string, Entry[]>()
  private commits = new Map<string, Commit>()

  constructor(
    files: Record<string, string> | null = {},
    readonly repo = 'alex/ensemble-daten',
  ) {
    if (files) this.write(files)
  }

  blobSha(bytes: Uint8Array): string {
    const head = utf8(`blob ${bytes.length}\0`)
    const all = new Uint8Array(head.length + bytes.length)
    all.set(head)
    all.set(bytes, head.length)
    return sha1(all)
  }

  private putBlob(bytes: Uint8Array): string {
    const sha = this.blobSha(bytes)
    this.blobs.set(sha, bytes)
    return sha
  }

  private putTree(entries: Entry[]): string {
    const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))
    const sha = sha1(`tree ${JSON.stringify(sorted)}`)
    this.trees.set(sha, sorted)
    return sha
  }

  private flatten(treeSha: string | null, prefix = '', out: Flat = new Map()): Flat {
    for (const e of treeSha ? (this.trees.get(treeSha) ?? []) : []) {
      if (e.type === 'tree') this.flatten(e.sha, `${prefix}${e.name}/`, out)
      else out.set(prefix + e.name, { sha: e.sha, mode: e.mode })
    }
    return out
  }

  private build(flat: Flat): string {
    const here: Entry[] = []
    const dirs = new Map<string, Flat>()
    for (const [path, v] of flat) {
      const i = path.indexOf('/')
      if (i === -1) here.push({ name: path, mode: v.mode, type: 'blob', sha: v.sha })
      else {
        const dir = path.slice(0, i)
        if (!dirs.has(dir)) dirs.set(dir, new Map())
        dirs.get(dir)!.set(path.slice(i + 1), v)
      }
    }
    for (const [name, sub] of dirs) here.push({ name, mode: '040000', type: 'tree', sha: this.build(sub) })
    return this.putTree(here)
  }

  private newCommit(tree: string, parents: string[], message: string, date = this.clock()): string {
    const sha = sha1(`commit ${tree} ${parents.join(',')} ${message} ${date} ${this.commits.size}`)
    this.commits.set(sha, { tree, parents, message, date })
    return sha
  }

  head(branch = this.defaultBranch): string | null {
    return this.refs.get(branch) ?? null
  }

  private treeOf(branch: string): string | null {
    const head = this.head(branch)
    return head ? this.commits.get(head)!.tree : null
  }

  files(branch = this.defaultBranch): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [path, v] of this.flatten(this.treeOf(branch))) out[path] = decode(this.blobs.get(v.sha)!)
    return out
  }

  bytes(path: string, branch = this.defaultBranch): Uint8Array | null {
    const file = this.flatten(this.treeOf(branch)).get(path)
    return file ? this.blobs.get(file.sha)! : null
  }

  history(branch = this.defaultBranch): string[] {
    const out: string[] = []
    for (let sha = this.head(branch); sha; sha = this.commits.get(sha)!.parents[0] ?? null) out.push(this.commits.get(sha)!.message)
    return out
  }

  write(files: Record<string, string | null>, branch = this.defaultBranch, opts: { orphan?: boolean; message?: string; date?: number } = {}): string {
    const parent = opts.orphan ? null : this.head(branch)
    const flat = this.flatten(parent ? this.commits.get(parent)!.tree : null)
    for (const [path, text] of Object.entries(files)) {
      if (text === null) drop(flat, path)
      else flat.set(path, { sha: this.putBlob(utf8(text)), mode: '100644' })
    }
    const sha = this.newCommit(this.build(flat), parent ? [parent] : [], opts.message ?? 'test', opts.date)
    this.refs.set(branch, sha)
    return sha
  }

  answer(number: number, body: string, bot = false): void {
    const id = this.pulls.reduce((n, p) => n + p.comments.length, 0) + 1
    this.pulls[number - 1].comments.push({ id, body, user: { login: bot ? 'checks[bot]' : 'alex', type: bot ? 'Bot' : 'User' }, created_at: new Date(this.clock()).toISOString() })
  }

  private descends(sha: string, ancestor: string): boolean {
    const seen = new Set<string>()
    const queue = [sha]
    while (queue.length) {
      const next = queue.shift()!
      if (next === ancestor) return true
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(...(this.commits.get(next)?.parents ?? []))
    }
    return false
  }

  private etagged(req: Request, body: unknown): Response {
    const etag = `"${sha1(JSON.stringify(body))}"`
    if (req.headers.get('if-none-match') === etag) return reply(304, null, { etag })
    return reply(200, body, { etag })
  }

  private failure(method: string, path: string): Response | null {
    const i = this.failures.findIndex((f) => f.method === method && f.path.test(path))
    if (i === -1) return null
    const f = this.failures[i]
    if (f.times === undefined || --f.times <= 0) this.failures.splice(i, 1)
    return reply(f.status, { message: f.message ?? 'failure' }, f.headers)
  }

  fetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    const method = req.method.toUpperCase()
    const prefix = `/repos/${this.repo}`
    const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname
    let res: Response
    if (url.origin !== 'https://api.github.com' || !url.pathname.startsWith(prefix)) res = reply(404, { message: 'Not Found' })
    else if (req.headers.get('authorization') !== `Bearer ${this.token}`) res = reply(401, { message: 'Bad credentials' })
    else res = this.failure(method, path) ?? (await this.route(method, path, url, req))
    this.calls.push({ method, path, status: res.status })
    return res
  }

  writes(): number {
    return this.calls.filter((c) => c.method !== 'GET' && c.status < 300).length
  }

  private pullRoute(method: string, path: string, req: Request, body: Record<string, unknown> | null): Response {
    if (!this.pullRights) return reply(403, { message: 'Resource not accessible by personal access token' })
    const invalid = (errors: object[]) => reply(422, { message: 'Validation Failed', errors })
    if (method === 'POST' && path === '/pulls') {
      const { title, head, base } = body as { title: string; head: string; base: string }
      const text = String(body!.body ?? '')
      if (!this.refs.has(head)) return invalid([{ resource: 'PullRequest', field: 'head', code: 'invalid' }])
      if (!this.refs.has(base)) return invalid([{ resource: 'PullRequest', field: 'base', code: 'invalid' }])
      if (text.length > 65_536) return invalid([{ resource: 'Issue', code: 'custom', field: 'body', message: 'body is too long (maximum is 65536 characters)' }])
      if (this.descends(this.refs.get(base)!, this.refs.get(head)!)) return invalid([{ resource: 'PullRequest', code: 'custom', message: `No commits between ${base} and ${head}` }])
      if (this.pulls.some((p) => p.state === 'open' && p.head === head)) return invalid([{ resource: 'PullRequest', code: 'custom', message: `A pull request already exists for alex:${head}.` }])
      const pull: Pull = { number: this.pulls.length + 1, title, body: text, head, base, state: 'open', comments: [] }
      this.pulls.push(pull)
      return reply(201, { number: pull.number, html_url: `https://github.com/${this.repo}/pull/${pull.number}`, state: pull.state })
    }
    const pull = this.pulls[Number(/\/(\d+)/.exec(path)?.[1]) - 1]
    if (!pull) return reply(404, { message: 'Not Found' })
    if (method === 'PATCH' && path === `/pulls/${pull.number}`) {
      pull.state = body!.state as Pull['state']
      return reply(200, { number: pull.number, state: pull.state })
    }
    if (method === 'GET' && path === `/issues/${pull.number}/comments`) return this.etagged(req, pull.comments)
    return reply(404, { message: `No route ${method} ${path}` })
  }

  private async route(method: string, path: string, url: URL, req: Request): Promise<Response> {
    const body = method === 'GET' || method === 'DELETE' ? null : ((await req.json()) as Record<string, unknown>)
    if (method !== 'GET') this.beforeWrite?.(method, path)
    const raw = (req.headers.get('accept') ?? '').includes('raw')
    let m: RegExpExecArray | null
    if (/^\/(?:pulls|issues)(?:\/|$)/.test(path)) return this.pullRoute(method, path, req, body)
    if (method === 'GET' && path === '') return reply(200, { private: this.isPrivate, default_branch: this.defaultBranch, permissions: { push: true } })
    if (method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
      if (!this.refs.size) return reply(409, { message: 'Git Repository is empty.' })
      const sha = this.refs.get(decodeURIComponent(m[1]))
      return sha ? this.etagged(req, { ref: `refs/heads/${m[1]}`, object: { sha, type: 'commit' } }) : reply(404, { message: 'Not Found' })
    }
    if (method === 'GET' && (m = /^\/git\/matching-refs\/heads\/(.*)$/.exec(path))) {
      if (!this.refs.size) return reply(409, { message: 'Git Repository is empty.' })
      const prefix = decodeURIComponent(m[1])
      const refs = [...this.refs].filter(([b]) => b.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))
      return this.etagged(req, refs.map(([b, sha]) => ({ ref: `refs/heads/${b}`, object: { sha, type: 'commit' } })))
    }
    if (method === 'GET' && (m = /^\/git\/commits\/([0-9a-f]+)$/.exec(path))) {
      const c = this.commits.get(m[1])
      if (!c) return reply(404, { message: 'Not Found' })
      return reply(200, { sha: m[1], tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })), committer: { date: new Date(c.date).toISOString() } })
    }
    if (method === 'GET' && (m = /^\/git\/trees\/([0-9a-f]+)$/.exec(path))) {
      const entries = this.trees.get(m[1])
      if (!entries) return reply(404, { message: 'Not Found' })
      const size = (e: Entry) => (e.type === 'blob' ? { size: this.blobs.get(e.sha)!.length } : {})
      const tree =
        url.searchParams.get('recursive') === '1'
          ? [...this.flatten(m[1])].map(([p, v]) => ({ path: p, mode: v.mode, type: 'blob', sha: v.sha, size: this.blobs.get(v.sha)!.length }))
          : entries.map((e) => ({ path: e.name, mode: e.mode, type: e.type, sha: e.sha, ...size(e) }))
      return reply(200, { sha: m[1], tree, truncated: false })
    }
    if (method === 'GET' && (m = /^\/git\/blobs\/([0-9a-f]+)$/.exec(path))) {
      const bytes = this.blobs.get(m[1])
      if (!bytes) return reply(404, { message: 'Not Found' })
      return raw ? reply(200, bytes, { 'content-type': 'text/plain; charset=utf-8' }) : reply(200, { sha: m[1], content: toBase64(bytes), encoding: 'base64' })
    }
    if (method === 'GET' && (m = /^\/contents\/(.+)$/.exec(path))) {
      const file = this.flatten(this.treeOf(url.searchParams.get('ref') ?? this.defaultBranch)).get(decodeURIComponent(m[1]))
      if (!file) return reply(404, { message: 'Not Found' })
      const bytes = this.blobs.get(file.sha)!
      return raw ? reply(200, bytes, { 'content-type': 'application/vnd.github.raw+json; charset=utf-8' }) : reply(200, { sha: file.sha, content: toBase64(bytes), encoding: 'base64' })
    }
    if (method === 'POST' && path === '/git/blobs') return reply(201, { sha: this.putBlob(body!.encoding === 'base64' ? fromBase64(body!.content as string) : utf8(body!.content as string)) })
    if (method === 'POST' && path === '/git/trees') {
      const flat = this.flatten((body!.base_tree as string | undefined) ?? null)
      for (const e of body!.tree as { path: string; mode: string; type: string; sha?: string | null; content?: string }[]) {
        if (e.content !== undefined) flat.set(e.path, { sha: this.putBlob(utf8(e.content)), mode: e.mode })
        else if (e.sha === null) drop(flat, e.path)
        else if (e.sha && this.blobs.has(e.sha)) flat.set(e.path, { sha: e.sha, mode: e.mode })
        else if (e.sha && this.trees.has(e.sha)) for (const [p, v] of this.flatten(e.sha)) flat.set(`${e.path}/${p}`, v)
        else return reply(422, { message: `tree.sha ${e.sha} is not a valid blob` })
      }
      return reply(201, { sha: this.build(flat) })
    }
    if (method === 'POST' && path === '/git/commits') {
      if (!this.trees.has(body!.tree as string)) return reply(422, { message: 'Tree SHA does not exist' })
      return reply(201, { sha: this.newCommit(body!.tree as string, body!.parents as string[], body!.message as string) })
    }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      const branch = decodeURIComponent(m[1])
      const current = this.refs.get(branch)
      const sha = body!.sha as string
      if (!current) return reply(422, { message: 'Reference does not exist' })
      if (!body!.force && !this.descends(sha, current)) return reply(422, { message: 'Update is not a fast forward' })
      this.refs.set(branch, sha)
      return reply(200, { ref: `refs/heads/${branch}`, object: { sha } })
    }
    if (method === 'POST' && path === '/git/refs') {
      const branch = String(body!.ref).replace(/^refs\/heads\//, '')
      if (this.refs.has(branch)) return reply(422, { message: 'Reference already exists' })
      this.refs.set(branch, body!.sha as string)
      return reply(201, { ref: body!.ref, object: { sha: body!.sha } })
    }
    if (method === 'DELETE' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      const branch = decodeURIComponent(m[1])
      if (!this.refs.delete(branch)) return reply(422, { message: 'Reference does not exist' })
      for (const pull of this.pulls) if (pull.head === branch) pull.state = 'closed'
      return reply(204, null)
    }
    if (method === 'PUT' && (m = /^\/contents\/(.+)$/.exec(path))) {
      const file = decodeURIComponent(m[1])
      const branch = (body!.branch as string | undefined) ?? this.defaultBranch
      if (this.refs.size && !this.refs.has(branch)) return reply(404, { message: `Branch ${branch} not found` })
      const existing = this.flatten(this.treeOf(branch)).get(file)
      if (existing && !body!.sha) return reply(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' })
      if (existing && body!.sha !== existing.sha) return reply(409, { message: `${file} does not match ${String(body!.sha)}` })
      this.write({ [file]: new TextDecoder().decode(fromBase64(body!.content as string)) }, branch, { message: body!.message as string })
      return reply(201, { content: { path: file, sha: this.flatten(this.treeOf(branch)).get(file)!.sha } })
    }
    return reply(404, { message: `No route ${method} ${path}` })
  }
}
