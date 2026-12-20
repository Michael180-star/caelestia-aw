import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceStatus } from '../../src/platform/types'
import { piperArchive, voiceFor, whisperFiles, type VoiceFile } from './catalog'
import { local } from './download'
import { VoiceHost, type HostDeps, type VoiceWorker } from './host'
import type { TranscribeJob, TranscribeResult } from './worker'

const want = { language: 'de', voice: '', fast: true }

class FakeWorker extends EventEmitter implements VoiceWorker {
  jobs: TranscribeJob[] = []
  killed = false
  postMessage(job: TranscribeJob) {
    this.jobs.push(job)
  }
  reply(r: TranscribeResult) {
    this.emit('message', r)
  }
  kill() {
    this.killed = true
    this.emit('exit')
  }
}

let dir = ''
let workers: FakeWorker[] = []
let emitted: VoiceStatus[] = []
let deps: HostDeps

async function place(files: VoiceFile[]) {
  for (const f of files) {
    const path = local(dir, f.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, '')
    await truncate(path, f.size)
  }
}

async function placePiper() {
  await mkdir(join(dir, 'piper'), { recursive: true })
  await writeFile(join(dir, 'piper', '.ok'), piperArchive('linux', 'x64')!.sha256)
}

const settle = () => new Promise((r) => setTimeout(r, 20))

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ensemble-host-'))
  workers = []
  emitted = []
  deps = {
    dir,
    tmp: dir,
    platform: 'linux',
    arch: 'x64',
    fetch: async () => new Response('weg', { status: 503 }),
    fork: () => {
      const w = new FakeWorker()
      workers.push(w)
      return w
    },
    emit: (s) => emitted.push(s),
  }
})
afterEach(async () => {
  vi.useRealTimers()
  await rm(dir, { recursive: true, force: true })
})

describe('VoiceHost', () => {
  it('says what is missing and how big it is', async () => {
    const s = await new VoiceHost(deps).status(want)
    const size = [...whisperFiles(true), ...voiceFor(want).files].reduce((n, f) => n + f.size, piperArchive('linux', 'x64')!.size)
    expect(s).toMatchObject({ listen: false, speak: true, download: { state: 'missing', progress: 0, error: null, size } })
    expect(s.voices.map((v) => v.id)).toContain('de_DE-thorsten-medium')
  })

  it('is ready once every file is there with the right size', async () => {
    await place([...whisperFiles(true), ...voiceFor(want).files])
    await placePiper()
    const host = new VoiceHost(deps)
    expect(await host.status(want)).toMatchObject({ listen: true, download: { state: 'ready', progress: 1, size: 0 } })
    expect((await host.status({ ...want, fast: false })).listen).toBe(false)
    await truncate(local(dir, whisperFiles(true)[0].path), 1)
    expect((await host.status(want)).download?.state).toBe('missing')
  })

  it('reports a failed download and can be asked again', async () => {
    const host = new VoiceHost(deps)
    const s = await host.prepare(want)
    expect(s.download).toMatchObject({ state: 'error', error: 'HTTP 503' })
    expect(emitted.at(-1)).toEqual(s)
    expect(emitted[0].download?.state).toBe('downloading')
  })

  it('has no voices where Piper does not run', async () => {
    expect((await new VoiceHost({ ...deps, platform: 'darwin', arch: 'arm64' }).status(want)).voices).toEqual([])
  })

  it('transcribes in one worker and stops it after a while', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await place(whisperFiles(true))
    const host = new VoiceHost(deps)
    const audio = new Float32Array(16000)
    const first = host.transcribe(audio, want)
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    expect(workers[0].jobs[0]).toMatchObject({ id: 1, dir: join(dir, 'whisper'), model: 'onnx-community/whisper-base', language: 'de', audio })
    workers[0].reply({ id: 1, text: 'Hallo Ensemble' })
    expect(await first).toBe('Hallo Ensemble')
    const second = host.transcribe(audio, { language: 'en', fast: true })
    await vi.waitFor(() => expect(workers[0].jobs).toHaveLength(2))
    workers[0].reply({ id: 2, error: 'kaputt' })
    await expect(second).rejects.toThrow('kaputt')
    expect(workers).toHaveLength(1)
    vi.advanceTimersByTime(10 * 60_000)
    expect(workers[0].killed).toBe(true)
  })

  it('fails pending work when the worker dies and starts a new one next time', async () => {
    await place(whisperFiles(false))
    const host = new VoiceHost(deps)
    const pending = host.transcribe(new Float32Array(10), { language: 'de', fast: false })
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    workers[0].emit('exit')
    await expect(pending).rejects.toThrow('Spracherkennung beendet')
    const next = host.transcribe(new Float32Array(10), { language: 'de', fast: false })
    await vi.waitFor(() => expect(workers[1]?.jobs).toHaveLength(1))
    workers[1].reply({ id: 2, text: 'ok' })
    expect(await next).toBe('ok')
  })

  it('refuses to listen without the model and to speak without Piper', async () => {
    const host = new VoiceHost(deps)
    await expect(host.transcribe(new Float32Array(10), want)).rejects.toThrow('unavailable')
    await place(voiceFor(want).files)
    expect(await host.speak('Hallo', { language: 'de', voice: '', rate: 1 })).toBeNull()
    await settle()
    expect(workers).toHaveLength(0)
  })
})
