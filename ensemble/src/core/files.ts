import type { FileStore } from '../platform/types'
import { openJob } from './actions'
import { cleanName, filesIn, replaceFiles, UPLOADS, uploadPath, type FileRef } from './attachments'
import { GitHubError, type TreeChange } from './github/api'
import type { RepoSync } from './github/sync'
import { uid } from './ids'
import type { State } from './store'
import type { Attachment, Engine, TaskStatus } from './types'

interface FileUse {
  kept: Map<string, FileRef>
  shared: Map<string, FileRef>
}

const DAY_MS = 86_400_000
const SHARED_MS = 30 * DAY_MS
const YOUNG_MS = 7 * DAY_MS
const ENDED = new Set<TaskStatus>(['done', 'failed', 'cancelled'])

const bornAt = (id: string) => parseInt(/^f([0-9a-z]{8})[0-9a-z]{10}$/.exec(id)?.[1] ?? '', 36)

export function fileUse(s: Pick<State, 'messages' | 'tasks' | 'jobs'>, now: number): FileUse {
  const kept = new Map<string, FileRef>()
  const shared = new Map<string, FileRef>()
  const use = (files: FileRef[] = [], needed = false) => {
    for (const { id, name } of files) {
      kept.set(id, { id, name })
      if (needed || now - bornAt(id) < SHARED_MS) shared.set(id, { id, name })
    }
  }
  for (const m of Object.values(s.messages)) if (!m.deletedAt) use(m.files)
  for (const t of Object.values(s.tasks)) if (!t.deletedAt) use(t.files, !ENDED.has(t.status))
  for (const j of Object.values(s.jobs)) if (openJob(j)) use(filesIn(`${j.prompt}\n${j.notes ?? ''}`), true)
  return { kept, shared }
}

export class Files {
  private loading = new Map<string, Promise<Uint8Array | null>>()
  private refused = new Set<string>()

  constructor(
    private store: FileStore,
    private repo: () => RepoSync | null,
  ) {}

  async add(name: string, type: string, data: Uint8Array): Promise<Attachment> {
    const file = { id: uid('f'), name: cleanName(name), type, size: data.length }
    await this.store.put(file.id, file.name, data)
    return file
  }

  bytes(file: FileRef): Promise<Uint8Array | null> {
    const running = this.loading.get(file.id)
    if (running) return running
    const next = this.load(file).finally(() => this.loading.delete(file.id))
    this.loading.set(file.id, next)
    return next
  }

  private async load(file: FileRef): Promise<Uint8Array | null> {
    const here = await this.store.get(file.id, file.name)
    if (here) return here
    const repo = this.repo()
    const sha = (await repo?.list(UPLOADS))?.get(uploadPath(file))
    if (!repo || !sha) return null
    const data = await repo.gh.blobBytes(sha)
    await this.store.put(file.id, file.name, data)
    return data
  }

  async upload(files: FileRef[]): Promise<void> {
    const repo = this.repo()
    if (!repo || !files.length) return
    const present = await repo.list(UPLOADS)
    const changes: TreeChange[] = []
    for (const f of files) {
      const path = uploadPath(f)
      const data = present.has(path) || this.refused.has(path) ? null : await this.store.get(f.id, f.name)
      if (!data) continue
      try {
        changes.push({ path, sha: await repo.gh.createBlob(data) })
      } catch (e) {
        if (!(e instanceof GitHubError && (e.status === 413 || e.status === 422))) throw e
        this.refused.add(path)
      }
    }
    if (changes.length) await repo.commit(changes, 'ensemble: files')
  }

  async tidy({ kept, shared }: FileUse, now: number): Promise<void> {
    const old = (id: string) => now - bornAt(id) > YOUNG_MS
    await this.store.remove((await this.store.ids()).filter((id) => !kept.has(id) && old(id)))
    const unused = (path: string) => {
      const id = path.split('/')[1]
      return !shared.has(id) && old(id)
    }
    await this.repo()?.removeWhere(UPLOADS, unused, 'ensemble: cleanup')
  }

  async place(text: string, engine: Engine): Promise<string> {
    const files = filesIn(text)
    if (engine === 'cloud') {
      await this.upload(files)
      return text
    }
    const paths = new Map<string, string | null>()
    for (const f of files) paths.set(f.id, await this.local(f))
    return replaceFiles(text, (f) => paths.get(f.id) ?? `${f.name} (nicht mehr da)`)
  }

  private async local(file: FileRef): Promise<string | null> {
    const { path } = this.store
    if (!path) return null
    return (await path(file.id, file.name)) ?? ((await this.bytes(file)) ? path(file.id, file.name) : null)
  }
}
