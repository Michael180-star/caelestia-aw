import type { OutputKind, TokenUse } from '../types'
import type { TreeEntry } from '../github/api'

export type CloudJobKind = 'chat' | 'task' | 'routine' | 'probe'
export type Gear = 'lean' | 'links' | 'all'

export interface CloudJob {
  id: string
  run: string
  kind: CloudJobKind
  title: string
  prompt: string
  system: string
  threadId: string
  taskId?: string
  routineId?: string
  origin: string
  createdAt: number
  state?: string
  look?: boolean | number
  sentAt?: number
  gear?: Gear
}

export interface RunInfo {
  run: string
  account: string
  device: string
  firedAt: number
  keepAliveMin: number
  sessionId?: string
  sessionUrl?: string
  pr?: number
  gear?: Gear
}

export interface RunAlive {
  run: string
  at: number
  until: number | null
  current: string | null
  done: string[]
  ended: boolean
  gear?: Gear
  tokens?: number
  rest?: number | null
  limit?: { text: string; resetsAt: number | null }
}

export interface RunStep {
  n: number
  at: number
  text: string
}

export interface RunTool {
  n: number
  at: number
  name: string
  input: Record<string, unknown>
}

export interface RunResult {
  status: 'done' | 'ask' | 'failed'
  text: string
  at: number
  notes?: number
  silent?: { account: string; url: string }
  usage?: TokenUse
  needs?: string
}

export interface RunFile {
  name: string
  sha: string
  size: number
}

export interface RunJobTree {
  steps: { n: number; sha: string }[]
  tools: { n: number; sha: string }[]
  files: RunFile[]
  result: string | null
}

export const PROTOCOL_VERSION = 1
export const RUN_PREFIX = 'claude/ensemble-'
export const runBranch = (run: string) => `${RUN_PREFIX}${run}`
export const runOf = (branch: string) => (branch.startsWith(RUN_PREFIX) ? branch.slice(RUN_PREFIX.length) : null)
export const inboxDir = (run: string) => `cloud/inbox/${run}`
export const jobPath = (run: string, job: string) => `${inboxDir(run)}/${job}.json`
export const notePath = (run: string, job: string, n: number) => `${inboxDir(run)}/${job}.note-${n}.json`
export const cancelPath = (run: string, job: string) => `${inboxDir(run)}/${job}.cancel`
export const movedPath = (run: string, job: string) => `${inboxDir(run)}/${job}.moved`
export const runInfoPath = (run: string) => `cloud/runs/${run}.json`
export const filePath = (job: string, name: string) => `files/${job}/${name}`
export const firePayload = (run: string, branch: string) => `lauf=${run} zweig=${branch}`
export const ROUTINE_PROMPT = 'Du bist der Cloud-Arbeiter von Ensemble. Lies zuerst .ensemble/CLOUD.md in diesem Repository und arbeite genau danach. Die Lauf-Kennung steht im Block <routine-fire-payload>.'

const KIND_BY_EXT: Record<string, OutputKind> = {
  md: 'document', docx: 'document', pdf: 'document', txt: 'document', odt: 'document',
  xlsx: 'sheet', csv: 'sheet', ods: 'sheet', pptx: 'deck', odp: 'deck', html: 'site',
  png: 'image', jpg: 'image', jpeg: 'image', svg: 'image', webp: 'image', gif: 'image',
  ts: 'code', tsx: 'code', js: 'code', mjs: 'code', py: 'code', json: 'code', sh: 'code',
}

export const fileKind = (name: string): OutputKind => KIND_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'other'

export function parseRunTree(entries: TreeEntry[]): { alive: string | null; jobs: Record<string, RunJobTree> } {
  const jobs: Record<string, RunJobTree> = {}
  const job = (id: string) => (jobs[id] ??= { steps: [], tools: [], files: [], result: null })
  let alive: string | null = null
  for (const e of entries) {
    if (e.type !== 'blob') continue
    if (e.path === 'alive.json') alive = e.sha
    let m: RegExpExecArray | null
    if ((m = /^progress\/([\w-]+)\/(\d+)\.json$/.exec(e.path))) job(m[1]).steps.push({ n: Number(m[2]), sha: e.sha })
    else if ((m = /^out\/([\w-]+)\/tools\/(\d+)\.json$/.exec(e.path))) job(m[1]).tools.push({ n: Number(m[2]), sha: e.sha })
    else if ((m = /^out\/([\w-]+)\/files\/([^/]+)$/.exec(e.path))) job(m[1]).files.push({ name: m[2], sha: e.sha, size: e.size ?? 0 })
    else if ((m = /^out\/([\w-]+)\/result\.json$/.exec(e.path))) job(m[1]).result = e.sha
  }
  for (const j of Object.values(jobs)) {
    j.steps.sort((a, b) => a.n - b.n)
    j.tools.sort((a, b) => a.n - b.n)
  }
  return { alive, jobs }
}
