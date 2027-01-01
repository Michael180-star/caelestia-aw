import { readFile, rm, stat } from 'node:fs/promises'
import type { Piece } from '../../src/core/voice/words'
import type { VoiceStatus, VoiceWant } from '../../src/platform/types'
import { listEntries } from './archive'
import { EAR_PARTS, earFiles, piperArchive, plan, voiceFor, voiceList, type PiperArchive, type Plan, type VoiceFile } from './catalog'
import { fetchFile, local, unpack, type Fetcher } from './download'
import { Piper } from './piper'
import type { Speech } from './wav'
import type { EarModel, EarPart, HearJob, HearResult } from './worker'

const IDLE = 10 * 60_000
const TICK = 250

export interface VoiceWorker {
  postMessage(job: HearJob): void
  on(event: 'message', cb: (r: HearResult) => void): unknown
  on(event: 'exit', cb: () => void): unknown
  kill(): unknown
}

export interface HostDeps {
  dir: string
  tmp: string
  platform: string
  arch: string
  phoneApp: string
  fetch: Fetcher
  fork(): VoiceWorker
  emit(s: VoiceStatus): void
}

export interface SpeakRequest {
  language: string
  voice: string
  rate: number
}

interface Pending {
  resolve(pieces: Piece[]): void
  reject(e: Error): void
}

export class VoiceHost {
  private archive: PiperArchive | null
  private job: Promise<void> | null = null
  private total = 0
  private loaded = 0
  private error: string | null = null
  private worker: VoiceWorker | null = null
  private pending = new Map<number, Pending>()
  private n = 0
  private idle: ReturnType<typeof setTimeout> | undefined
  private piper: Piper | null = null
  private packed: Promise<Set<string>> | null = null
  private tidied = false

  constructor(private d: HostDeps) {
    this.archive = piperArchive(d.platform, d.arch)
  }

  async status(want: VoiceWant): Promise<VoiceStatus> {
    const p = await this.plan(want)
    const state = this.job ? 'downloading' : !p.size ? 'ready' : this.error ? 'error' : 'missing'
    const progress = this.job ? (this.total ? this.loaded / this.total : 0) : state === 'ready' ? 1 : 0
    return {
      listen: !p.files.some((f) => f.path.startsWith('ear/')),
      speak: true,
      voices: this.archive ? voiceList() : [],
      download: { state, progress, error: state === 'error' ? this.error : null, size: this.job ? this.total : p.size },
    }
  }

  async prepare(want: VoiceWant): Promise<VoiceStatus> {
    this.job ??= this.download(want).finally(() => (this.job = null))
    await this.job.catch(() => undefined)
    const s = await this.status(want)
    this.d.emit(s)
    return s
  }

  async hear(audio: Float32Array, language: string): Promise<Piece[]> {
    const model = await this.model(language)
    if (!model) throw new Error('unavailable')
    const worker = this.spawn()
    clearTimeout(this.idle)
    const id = ++this.n
    try {
      const pieces = await new Promise<Piece[]>((resolve, reject) => {
        this.pending.set(id, { resolve, reject })
        worker.postMessage({ id, audio, model })
      })
      this.tidy()
      return pieces
    } finally {
      this.pending.delete(id)
      if (!this.pending.size) this.idle = setTimeout(() => this.stopWorker(), IDLE)
    }
  }

  async speak(text: string, req: SpeakRequest): Promise<Speech | null> {
    const voice = voiceFor(req)
    if (!this.archive || !(await this.piperReady()) || !(await this.present(voice.files))) return null
    this.piper ??= new Piper(local(this.d.dir, this.archive.bin), this.d.tmp)
    return this.piper.speak(local(this.d.dir, voice.files[0].path), 1 / Math.min(2, Math.max(0.5, req.rate || 1)), text)
  }

  dispose(): void {
    this.stopWorker()
    this.piper?.stop()
  }

  private async download(want: VoiceWant): Promise<void> {
    const p = await this.plan(want)
    this.total = p.size
    this.loaded = 0
    this.error = null
    let last = 0
    const tick = (n: number) => {
      this.loaded += n
      if (Date.now() - last < TICK) return
      last = Date.now()
      void this.status(want).then((s) => this.job && this.d.emit(s), () => undefined)
    }
    tick(0)
    try {
      for (const f of p.archive ? [...p.files, p.archive] : p.files) await fetchFile(this.d.fetch, f, this.d.dir, tick)
      if (p.archive) await unpack(p.archive, this.d.dir)
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
      throw e
    }
  }

  private async plan(want: VoiceWant): Promise<Plan> {
    const files = [...earFiles(want.language), ...voiceFor(want).files]
    const [there, packed] = await Promise.all([this.there(files), this.inside()])
    return plan(want, this.archive, (f) => there.has(f.path) || packed.has(`assets/${f.path}`), await this.piperReady())
  }

  private async model(language: string): Promise<EarModel | null> {
    const files = earFiles(language)
    const packed = await this.inside()
    const ours = files.every((f) => packed.has(`assets/${f.path}`))
    if (!ours && !(await this.present(files))) return null
    return Object.fromEntries(EAR_PARTS.map((part, i) => [part, ours ? { path: this.d.phoneApp, inside: `assets/${files[i].path}` } : { path: local(this.d.dir, files[i].path) }])) as Record<EarPart, EarModel[EarPart]>
  }

  private inside(): Promise<Set<string>> {
    return (this.packed ??= listEntries(this.d.phoneApp))
  }

  // Bis 0.8 lagen hier bis zu 700 MB Whisper, die niemand mehr braucht.
  private tidy(): void {
    if (this.tidied) return
    this.tidied = true
    void rm(local(this.d.dir, 'whisper'), { recursive: true, force: true }).catch(() => undefined)
  }

  private async there(files: VoiceFile[]): Promise<Set<string>> {
    const sizes = await Promise.all(files.map((f) => stat(local(this.d.dir, f.path)).then((s) => s.size, () => -1)))
    return new Set(files.filter((f, i) => sizes[i] === f.size).map((f) => f.path))
  }

  private async present(files: VoiceFile[]): Promise<boolean> {
    return (await this.there(files)).size === files.length
  }

  private async piperReady(): Promise<boolean> {
    const sha = this.archive?.sha256
    return !!sha && (await readFile(local(this.d.dir, 'piper/.ok'), 'utf8').then((s) => s === sha, () => false))
  }

  private spawn(): VoiceWorker {
    if (this.worker) return this.worker
    const worker = this.d.fork()
    worker.on('message', ({ id, pieces, error }) => {
      const job = this.pending.get(id)
      if (error !== undefined) job?.reject(new Error(error))
      else job?.resolve(pieces ?? [])
    })
    worker.on('exit', () => {
      if (this.worker === worker) this.worker = null
      for (const job of this.pending.values()) job.reject(new Error('Spracherkennung beendet'))
    })
    this.worker = worker
    return worker
  }

  private stopWorker(): void {
    clearTimeout(this.idle)
    const worker = this.worker
    this.worker = null
    worker?.kill()
  }
}
