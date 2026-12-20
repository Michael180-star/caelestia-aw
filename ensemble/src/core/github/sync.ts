import type { SyncedRef } from '../store'
import type { SyncHost } from '../sync/host'
import { isMemoryPath, MEMORY_PREFIX } from '../sync/docs'
import { utcDay } from '../time'
import { GitHubError, gitBlobSha, type GitHub, type TreeChange, type TreeEntry } from './api'

const STATE = 'state'
const MEMORY = 'memory'
const CLAIMS = 'claims'
const CLAIM_KEEP_MS = 14 * 86_400_000
const ATTEMPTS = 4

export const repoPath = (key: string): string | null => (isMemoryPath(key) ? `${MEMORY}${key.slice(MEMORY_PREFIX.length)}` : key.startsWith('/') ? `${STATE}${key}` : null)

export function docKey(path: string): string | null {
  if (path.startsWith(`${STATE}/`)) return path.slice(STATE.length)
  if (path.startsWith(`${MEMORY}/`)) return `${MEMORY_PREFIX}${path.slice(MEMORY.length)}`
  return null
}

export const claimDay = utcDay

interface Head {
  sha: string
  tree: string
  etag: string | null
}

export class RepoClosed extends Error {}

export class RepoSync {
  private head: Head | null = null
  private trees = new Map<string, TreeEntry[]>()
  private lists = new Map<string, { sha: string; files: Map<string, string> }>()
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  private host: SyncHost

  constructor(
    readonly gh: GitHub,
    host: SyncHost,
    readonly branch: string,
  ) {
    this.host = {
      ...host,
      apply: (key, content) => (this.live(), host.apply(key, content)),
      removed: (key) => (this.live(), host.removed(key)),
      markSynced: (key, ref, pushed) => (this.live(), host.markSynced(key, ref, pushed)),
    }
  }

  close(): void {
    this.closed = true
  }

  private live(): void {
    if (this.closed) throw new RepoClosed('repository closed')
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const step = () => (this.live(), fn())
    const run = this.queue.then(step, step)
    this.queue = run.catch(() => undefined)
    return run
  }

  pull(): Promise<boolean> {
    return this.serial(() => this.pullNow())
  }

  push(): Promise<void> {
    return this.serial(() => this.pushNow())
  }

  commit(changes: TreeChange[], message: string): Promise<string> {
    return this.serial(() => this.write(() => changes, message))
  }

  read(path: string): Promise<string | null> {
    return this.gh.file(path, this.branch)
  }

  list(dir: string): Promise<Map<string, string>> {
    return this.serial(() => this.listNow(dir))
  }

  removeWhere(dir: string, match: (path: string) => boolean, message: string): Promise<void> {
    return this.serial(async () => {
      await this.write(async () => [...(await this.listNow(dir)).keys()].filter(match).map((path) => ({ path, sha: null })), message)
    })
  }

  claim(key: string, at: number, device: string): Promise<boolean> {
    const path = `${CLAIMS}/${claimDay(at)}/${key}.json`
    return this.serial(async () => {
      for (let i = 0; i < ATTEMPTS; i++) {
        try {
          if ((await this.gh.createFile(path, JSON.stringify({ device, at: Date.now() }), 'ensemble: claim', this.branch)) === 'created') return true
          const held = await this.gh.file(path, this.branch)
          return held !== null && (JSON.parse(held) as { device?: string }).device === device
        } catch (e) {
          if (!(e instanceof GitHubError && e.status === 409)) throw e
        }
      }
      throw new GitHubError(409, 'claim conflict')
    })
  }

  expireClaims(now: number): Promise<void> {
    return this.serial(async () => {
      if (!this.head) await this.pullNow()
      if (!this.head) return
      const claims = (await this.entries(this.head.tree)).find((e) => e.path === CLAIMS && e.type === 'tree')
      if (!claims) return
      const cutoff = claimDay(now - CLAIM_KEEP_MS)
      const old = (await this.entries(claims.sha)).filter((e) => e.type === 'tree' && e.path < cutoff)
      const paths = new Map<string, string>()
      for (const day of old) await this.walk(day.sha, `${CLAIMS}/${day.path}/`, paths, new Set())
      if (paths.size) await this.write(() => [...paths.keys()].map((path) => ({ path, sha: null })), 'ensemble: cleanup')
    })
  }

  private async listNow(dir: string): Promise<Map<string, string>> {
    if (!this.head) await this.pullNow()
    if (!this.head) return new Map()
    let sha = this.head.tree
    for (const part of dir.split('/')) {
      const entry = (await this.entries(sha)).find((e) => e.path === part && e.type === 'tree')
      if (!entry) return new Map()
      sha = entry.sha
    }
    const cached = this.lists.get(dir)
    if (cached?.sha === sha) return cached.files
    const files = new Map<string, string>()
    for (const e of await this.gh.tree(sha, true)) if (e.type === 'blob') files.set(`${dir}/${e.path}`, e.sha)
    this.lists.set(dir, { sha, files })
    return files
  }

  private async entries(sha: string): Promise<TreeEntry[]> {
    const cached = this.trees.get(sha)
    if (cached) return cached
    const list = await this.gh.tree(sha)
    this.trees.set(sha, list)
    return list
  }

  private async walk(sha: string, prefix: string, out: Map<string, string>, seen: Set<string>, only?: string[]): Promise<void> {
    seen.add(sha)
    for (const e of await this.entries(sha)) {
      if (only && !only.includes(e.path)) continue
      if (e.type === 'tree') await this.walk(e.sha, `${prefix}${e.path}/`, out, seen)
      else if (e.type === 'blob') out.set(prefix + e.path, e.sha)
    }
  }

  private ref(key: string, path: string, sha: string, content: string): SyncedRef {
    return isMemoryPath(key) ? { id: path, sha, base: content } : { id: path, sha }
  }

  private async pullNow(): Promise<boolean> {
    const ref = await this.gh.ref(this.branch, this.head?.etag)
    if (ref === 'unchanged') return false
    if (ref === null) {
      this.head = null
      return false
    }
    if (this.head?.sha === ref.sha) {
      this.head.etag = ref.etag
      return false
    }
    const { tree } = await this.gh.commit(ref.sha)
    const remote = new Map<string, string>()
    const seen = new Set<string>()
    await this.walk(tree, '', remote, seen, [STATE, MEMORY])
    const errors: unknown[] = []
    for (const [path, sha] of remote) {
      this.live()
      const key = docKey(path)
      if (key === null || this.host.synced()[key]?.sha === sha) continue
      try {
        const content = await this.gh.blob(sha)
        this.host.apply(key, content)
        this.host.markSynced(key, this.ref(key, path, sha, content))
      } catch (e) {
        errors.push(e)
      }
    }
    for (const key of Object.keys(this.host.synced())) {
      const path = repoPath(key)
      if (path === null || remote.has(path)) continue
      this.host.markSynced(key, null)
      this.host.removed(key)
    }
    for (const sha of [...this.trees.keys()]) if (!seen.has(sha)) this.trees.delete(sha)
    if (errors.length) throw errors[0]
    this.head = { sha: ref.sha, tree, etag: ref.etag }
    return true
  }

  private async pushNow(): Promise<void> {
    if (!this.host.dirty().length) return
    let pushed: { key: string; ref: SyncedRef | null; content: string | null }[] = []
    await this.write(async () => {
      const changes: TreeChange[] = []
      pushed = []
      const synced = this.host.synced()
      for (const key of this.host.dirty()) {
        const path = repoPath(key)
        if (path === null) continue
        const content = this.host.build(key)
        if (content === null) {
          if (synced[key]) changes.push({ path, sha: null })
          pushed.push({ key, ref: null, content: null })
          continue
        }
        const sha = await gitBlobSha(content)
        if (synced[key]?.sha === sha) {
          this.host.markSynced(key, synced[key], content)
          continue
        }
        changes.push({ path, content })
        pushed.push({ key, ref: this.ref(key, path, sha, content), content })
      }
      return changes
    }, 'ensemble: sync')
    for (const p of pushed) this.host.markSynced(p.key, p.ref, p.content)
  }

  private async write(changes: () => TreeChange[] | Promise<TreeChange[]>, message: string): Promise<string> {
    for (let i = 0; i < ATTEMPTS; i++) {
      if (!this.head) await this.pullNow()
      if (!this.head) throw new GitHubError(409, 'repository is empty')
      const list = await changes()
      if (!list.length) return this.head.sha
      const tree = await this.gh.createTree(this.head.tree, list)
      const sha = await this.gh.createCommit(message, tree, [this.head.sha])
      this.live()
      if (await this.gh.updateRef(this.branch, sha)) {
        this.head = { sha, tree, etag: null }
        return sha
      }
      await this.pullNow()
    }
    throw new GitHubError(409, 'sync conflict')
  }
}
