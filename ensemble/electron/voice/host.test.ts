import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceStatus } from '../../src/platform/types'
import { earFiles, piperArchive, voiceFor, type VoiceFile } from './catalog'
import { local } from './download'
import { VoiceHost, type HostDeps, type VoiceWorker } from './host'
import type { HearJob, HearResult } from './worker'

const want = { language: 'de', voice: '' }
const english = { language: 'en', voice: '' }

class FakeWorker extends EventEmitter implements VoiceWorker {
  jobs: HearJob[] = []
  killed = false
  postMessage(job: HearJob) {
    this.jobs.push(job)
  }
  reply(r: HearResult) {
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

async function placePhoneApp() {
  const ear = Object.fromEntries(earFiles('de').map((f) => [`assets/${f.path}`, new Uint8Array(3)]))
  await writeFile(deps.phoneApp, zipSync(ear))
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
    phoneApp: join(dir, 'Ensemble.apk'),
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
    const size = [...earFiles('de'), ...voiceFor(want).files].reduce((n, f) => n + f.size, piperArchive('linux', 'x64')!.size)
    expect(s).toMatchObject({ listen: false, speak: true, download: { state: 'missing', progress: 0, error: null, size } })
    expect(s.voices.map((v) => v.id)).toContain('de_DE-thorsten-medium')
  })

  it('is ready once every file is there with the right size', async () => {
    await place([...earFiles('de'), ...voiceFor(want).files])
    await placePiper()
    const host = new VoiceHost(deps)
    expect(await host.status(want)).toMatchObject({ listen: true, download: { state: 'ready', progress: 1, size: 0 } })
    expect((await host.status(english)).listen).toBe(false)
    await truncate(local(dir, earFiles('de')[0].path), 1)
    expect((await host.status(want)).download?.state).toBe('missing')
  })

  it('understands German from the start, the model comes with the phone app', async () => {
    await placePhoneApp()
    const host = new VoiceHost(deps)
    const voice = voiceFor(want).files.reduce((n, f) => n + f.size, piperArchive('linux', 'x64')!.size)
    expect(await host.status(want)).toMatchObject({ listen: true, download: { state: 'missing', size: voice } })
    expect((await host.status(english)).listen).toBe(false)
    void host.hear(new Float32Array(16000), 'de').catch(() => undefined)
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    expect(workers[0].jobs[0].model.encoder).toEqual({ path: deps.phoneApp, inside: 'assets/ear/de/encoder.onnx' })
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

  it('listens in one worker and stops it after a while', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await place([...earFiles('de'), ...earFiles('en')])
    const host = new VoiceHost(deps)
    const audio = new Float32Array(16000)
    const first = host.hear(audio, 'de')
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    expect(workers[0].jobs[0]).toMatchObject({ id: 1, model: { encoder: { path: join(dir, 'ear', 'de', 'encoder.onnx') }, tokens: { path: join(dir, 'ear', 'de', 'tokens.txt') } }, audio })
    workers[0].reply({ id: 1, pieces: [{ at: 40, text: ' Hallo' }] })
    expect(await first).toEqual([{ at: 40, text: ' Hallo' }])
    const second = host.hear(audio, 'en')
    await vi.waitFor(() => expect(workers[0].jobs).toHaveLength(2))
    workers[0].reply({ id: 2, error: 'kaputt' })
    await expect(second).rejects.toThrow('kaputt')
    expect(workers).toHaveLength(1)
    vi.advanceTimersByTime(10 * 60_000)
    expect(workers[0].killed).toBe(true)
  })

  it('fails pending work when the worker dies and starts a new one next time', async () => {
    await place(earFiles('de'))
    const host = new VoiceHost(deps)
    const pending = host.hear(new Float32Array(10), 'de')
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    workers[0].emit('exit')
    await expect(pending).rejects.toThrow('Spracherkennung beendet')
    const next = host.hear(new Float32Array(10), 'de')
    await vi.waitFor(() => expect(workers[1]?.jobs).toHaveLength(1))
    workers[1].reply({ id: 2, pieces: [] })
    expect(await next).toEqual([])
  })

  it('clears away the old Whisper files once the new ear has worked', async () => {
    const old = join(dir, 'whisper', 'onnx-community', 'whisper-small')
    await mkdir(old, { recursive: true })
    await writeFile(join(old, 'config.json'), '{}')
    await place([...earFiles('de'), ...voiceFor(want).files])
    const host = new VoiceHost(deps)
    const first = host.hear(new Float32Array(10), 'de')
    await vi.waitFor(() => expect(workers[0]?.jobs).toHaveLength(1))
    workers[0].reply({ id: 1, error: 'kaputt' })
    await expect(first).rejects.toThrow('kaputt')
    await settle()
    expect(existsSync(old)).toBe(true)
    const second = host.hear(new Float32Array(10), 'de')
    await vi.waitFor(() => expect(workers[0].jobs).toHaveLength(2))
    workers[0].reply({ id: 2, pieces: [] })
    await second
    await vi.waitFor(() => expect(existsSync(join(dir, 'whisper'))).toBe(false))
    expect(existsSync(local(dir, voiceFor(want).files[0].path))).toBe(true)
  })

  it('refuses to listen without the model and to speak without Piper', async () => {
    const host = new VoiceHost(deps)
    await expect(host.hear(new Float32Array(10), 'de')).rejects.toThrow('unavailable')
    await place(voiceFor(want).files)
    expect(await host.speak('Hallo', { language: 'de', voice: '', rate: 1 })).toBeNull()
    await settle()
    expect(workers).toHaveLength(0)
  })
})
