import { toBase64, utf8 } from '../base64'

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAt: number | null = null,
  ) {
    super(message)
  }
}

export interface TreeEntry {
  path: string
  mode: string
  type: 'blob' | 'tree' | 'commit'
  sha: string
  size?: number
}

export type TreeChange = { path: string; content: string } | { path: string; sha: string | null; mode?: string; type?: 'blob' | 'tree' }

export interface RepoInfo {
  private: boolean
  defaultBranch: string
  canPush: boolean
}

export interface BranchRef {
  branch: string
  sha: string
}

export interface PullDraft {
  title: string
  body: string
  head: string
  base: string
}

export interface RawComment {
  id: number
  body?: string | null
  user?: { type?: string } | null
  created_at: string
}

export interface PullComment {
  id: number
  body: string
  bot: boolean
  at: number
}

export const pullComment = (c: RawComment): PullComment => ({ id: c.id, body: c.body ?? '', bot: c.user?.type === 'Bot', at: Date.parse(c.created_at) })

export interface GitHub {
  readonly repo: string
  repoInfo(): Promise<RepoInfo>
  ref(branch: string, etag?: string | null): Promise<{ sha: string; etag: string | null } | 'unchanged' | null>
  matchingRefs(prefix: string, etag?: string | null): Promise<{ refs: BranchRef[]; etag: string | null } | 'unchanged'>
  commit(sha: string): Promise<{ tree: string; parents: string[]; date: number }>
  tree(sha: string, recursive?: boolean): Promise<TreeEntry[]>
  blob(sha: string): Promise<string>
  blobBytes(sha: string): Promise<Uint8Array>
  createBlob(data: Uint8Array): Promise<string>
  file(path: string, ref: string): Promise<string | null>
  fileBytes(path: string, ref: string): Promise<Uint8Array | null>
  createTree(base: string | null, changes: TreeChange[]): Promise<string>
  createCommit(message: string, tree: string, parents: string[]): Promise<string>
  updateRef(branch: string, sha: string): Promise<boolean>
  createRef(branch: string, sha: string): Promise<boolean>
  deleteRef(branch: string): Promise<void>
  createFile(path: string, text: string, message: string, branch?: string): Promise<'created' | 'exists'>
  openPull(pull: PullDraft): Promise<{ number: number; url: string }>
  closePull(number: number): Promise<void>
  comments(number: number, etag?: string | null): Promise<{ comments: PullComment[]; etag: string | null } | 'unchanged'>
  mayOpenPulls(base: string): Promise<boolean>
}

export const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/

const API = 'https://api.github.com'

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

function retryAt(res: Response): number | null {
  const after = Number(res.headers.get('retry-after'))
  if (after > 0) return Date.now() + after * 1000
  const reset = Number(res.headers.get('x-ratelimit-reset'))
  return res.headers.get('x-ratelimit-remaining') === '0' && reset > 0 ? reset * 1000 : null
}

function errorOf(res: Response, text: string): GitHubError {
  let message = text
  try {
    message = (JSON.parse(text) as { message?: string }).message ?? text
  } catch {
    message = text
  }
  return new GitHubError(res.status, message || `GitHub ${res.status}`, retryAt(res))
}

export const missingRight = (e: unknown) => e instanceof GitHubError && e.status === 403 && /not accessible/i.test(e.message)

export async function gitBlobSha(text: string): Promise<string> {
  const body = utf8(text)
  const head = utf8(`blob ${body.length}\0`)
  const all = new Uint8Array(head.length + body.length)
  all.set(head)
  all.set(body, head.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', all))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createGitHub(o: { repo: string; token: string; fetch: typeof fetch }): GitHub {
  const base = `${API}/repos/${o.repo}`

  function call(method: string, path: string, init: { body?: unknown; etag?: string | null; raw?: boolean } = {}): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${o.token}`,
      accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
    }
    if (init.etag) headers['if-none-match'] = init.etag
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    return o.fetch(`${base}${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), cache: 'no-store' })
  }

  async function json<T>(method: string, path: string, init?: { body?: unknown }): Promise<T> {
    const res = await call(method, path, init)
    if (!res.ok) throw errorOf(res, await res.text().catch(() => ''))
    return (await res.json()) as T
  }

  async function raw(path: string): Promise<Response | null> {
    const res = await call('GET', path, { raw: true })
    if (res.status === 404) return null
    if (!res.ok) throw errorOf(res, await res.text().catch(() => ''))
    return res
  }

  async function rawBlob(sha: string): Promise<Response> {
    const res = await raw(`/git/blobs/${sha}`)
    if (!res) throw new GitHubError(404, `blob ${sha} missing`)
    return res
  }

  return {
    repo: o.repo,
    async repoInfo() {
      const data = await json<{ private: boolean; default_branch: string; permissions?: { push?: boolean } }>('GET', '')
      return { private: data.private, defaultBranch: data.default_branch, canPush: data.permissions?.push !== false }
    },
    async ref(branch, etag) {
      const res = await call('GET', `/git/ref/heads/${encodePath(branch)}`, { etag })
      if (res.status === 304) return 'unchanged'
      if (res.status === 404 || res.status === 409) return null
      if (!res.ok) throw errorOf(res, await res.text().catch(() => ''))
      const data = (await res.json()) as { object: { sha: string } }
      return { sha: data.object.sha, etag: res.headers.get('etag') }
    },
    async matchingRefs(prefix, etag) {
      const res = await call('GET', `/git/matching-refs/heads/${encodePath(prefix)}`, { etag })
      if (res.status === 304) return 'unchanged'
      if (res.status === 409) return { refs: [], etag: null }
      if (!res.ok) throw errorOf(res, await res.text().catch(() => ''))
      const data = (await res.json()) as { ref: string; object: { sha: string } }[]
      return { refs: data.map((r) => ({ branch: r.ref.replace(/^refs\/heads\//, ''), sha: r.object.sha })), etag: res.headers.get('etag') }
    },
    async commit(sha) {
      const data = await json<{ tree: { sha: string }; parents: { sha: string }[]; committer: { date: string } }>('GET', `/git/commits/${sha}`)
      return { tree: data.tree.sha, parents: data.parents.map((p) => p.sha), date: Date.parse(data.committer.date) }
    },
    async tree(sha, recursive = false) {
      const data = await json<{ tree: TreeEntry[]; truncated?: boolean }>('GET', `/git/trees/${sha}${recursive ? '?recursive=1' : ''}`)
      if (data.truncated) throw new GitHubError(413, 'tree truncated')
      return data.tree
    },
    blob: async (sha) => (await rawBlob(sha)).text(),
    blobBytes: async (sha) => new Uint8Array(await (await rawBlob(sha)).arrayBuffer()),
    async createBlob(data) {
      return (await json<{ sha: string }>('POST', '/git/blobs', { body: { content: toBase64(data), encoding: 'base64' } })).sha
    },
    async file(path, ref) {
      const res = await raw(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
      return res ? res.text() : null
    },
    async fileBytes(path, ref) {
      const res = await raw(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
      return res ? new Uint8Array(await res.arrayBuffer()) : null
    },
    async createTree(baseTree, changes) {
      const tree = changes.map((c) =>
        'content' in c ? { path: c.path, mode: '100644', type: 'blob', content: c.content } : { path: c.path, mode: c.mode ?? (c.type === 'tree' ? '040000' : '100644'), type: c.type ?? 'blob', sha: c.sha },
      )
      return (await json<{ sha: string }>('POST', '/git/trees', { body: baseTree ? { base_tree: baseTree, tree } : { tree } })).sha
    },
    async createCommit(message, tree, parents) {
      return (await json<{ sha: string }>('POST', '/git/commits', { body: { message, tree, parents } })).sha
    },
    async updateRef(branch, sha) {
      const res = await call('PATCH', `/git/refs/heads/${encodePath(branch)}`, { body: { sha, force: false } })
      if (res.ok) return true
      const text = await res.text().catch(() => '')
      if (res.status === 409 || (res.status === 422 && /fast.forward/i.test(text))) return false
      throw errorOf(res, text)
    },
    async createRef(branch, sha) {
      const res = await call('POST', '/git/refs', { body: { ref: `refs/heads/${branch}`, sha } })
      if (res.ok) return true
      const text = await res.text().catch(() => '')
      if (res.status === 422 && /already exists/i.test(text)) return false
      throw errorOf(res, text)
    },
    async deleteRef(branch) {
      const res = await call('DELETE', `/git/refs/heads/${encodePath(branch)}`)
      if (res.ok || res.status === 404 || res.status === 422) return
      throw errorOf(res, await res.text().catch(() => ''))
    },
    async createFile(path, text, message, branch) {
      const body = { message, content: toBase64(utf8(text)), ...(branch ? { branch } : {}) }
      const res = await call('PUT', `/contents/${encodePath(path)}`, { body })
      if (res.ok) return 'created'
      const reply = await res.text().catch(() => '')
      if (res.status === 422 && /sha/i.test(reply)) return 'exists'
      throw errorOf(res, reply)
    },
    async openPull(pull) {
      const data = await json<{ number: number; html_url: string }>('POST', '/pulls', { body: pull })
      return { number: data.number, url: data.html_url }
    },
    async closePull(number) {
      await json('PATCH', `/pulls/${number}`, { body: { state: 'closed' } })
    },
    async comments(number, etag) {
      const res = await call('GET', `/issues/${number}/comments?per_page=100`, { etag })
      if (res.status === 304) return 'unchanged'
      if (!res.ok) throw errorOf(res, await res.text().catch(() => ''))
      return { comments: ((await res.json()) as RawComment[]).map(pullComment), etag: res.headers.get('etag') }
    },
    async mayOpenPulls(base) {
      const res = await call('POST', '/pulls', { body: { title: 'Ensemble', body: '', head: 'ensemble/pruefung', base } })
      if (res.status === 422) return true
      const error = errorOf(res, await res.text().catch(() => ''))
      if (missingRight(error)) return false
      throw error
    },
  }
}
