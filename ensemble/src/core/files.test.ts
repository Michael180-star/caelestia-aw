import { beforeEach, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { clear, createStore } from 'idb-keyval'
import { idbFiles } from '../platform/files'
import type { FileStore } from '../platform/types'
import { utf8 } from './base64'
import { cleanName, fileMark, filesIn, MAX_NAME, withFiles } from './attachments'
import { Files, fileUse } from './files'
import { createGitHub } from './github/api'
import { FakeGitHub } from './github/fake'
import { RepoSync } from './github/sync'
import type { SyncHost } from './sync/host'
import type { Attachment, Job, Message, Task } from './types'

const photo = { id: 'f1', name: 'Foto 1.jpg', type: 'image/jpeg', size: 3 }
const plan = { id: 'f2', name: 'Plan (final).pdf', type: 'application/pdf', size: 4 }
const quiet: SyncHost = { synced: () => ({}), dirty: () => [], build: () => null, apply: () => undefined, removed: () => undefined, markSynced: () => undefined }

const repoOf = (fake: FakeGitHub) => new RepoSync(createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch }), quiet, 'main')
const onDisk = (store: FileStore): FileStore => ({ ...store, path: async (id, name) => ((await store.get(id, name)) ? `/daten/files/${id}/${name}` : null) })
const uploads = (fake: FakeGitHub) => Object.keys(fake.files()).filter((path) => path.startsWith('uploads/'))

const DAY = 86_400_000
const now = new Date('2026-12-11T10:00:00').getTime()
const from = (days: number, name: string): Attachment => ({ id: `f${(now - days * DAY).toString(36)}${name.replace(/[^a-z]/g, '').padEnd(10, '0').slice(0, 10)}`, name, type: '', size: 1 })
const message = (over: Partial<Message>): Message => ({ id: 'm1', threadId: 'main', role: 'user', text: '', createdAt: 0, updatedAt: 0, ...over })
const task = (over: Partial<Task>): Task => ({ id: 't1', title: 'T', goal: 'G', status: 'done', threadId: 'main', createdAt: 0, updatedAt: 0, costUsd: 0, steps: [], ...over })
const job = (over: Partial<Job>): Job => ({ id: 'j1', kind: 'chat', threadId: 'main', prompt: '', state: 'pending', waitUntil: null, attempts: 0, origin: 'pc', createdAt: 0, updatedAt: 0, ...over })
const byId = <T extends { id: string }>(...items: T[]) => Object.fromEntries(items.map((i) => [i.id, i]))
const names = (files: Map<string, { name: string }>) => [...files.values()].map((f) => f.name).sort()

let pcDb = createStore('test-pc', 'files')
let phoneDb = createStore('test-phone', 'files')

beforeEach(async () => {
  pcDb = createStore('test-pc', 'files')
  phoneDb = createStore('test-phone', 'files')
  await Promise.all([clear(pcDb), clear(phoneDb)])
})

describe('file references', () => {
  it('travel inside the text and are found again', () => {
    const text = withFiles('Schau dir das an', [photo, plan])
    expect(text.startsWith('Schau dir das an\n\nAngehängte Dateien')).toBe(true)
    expect(text).toContain(`- ${fileMark(photo)}`)
    expect(filesIn(text)).toEqual([{ id: 'f1', name: 'Foto 1.jpg' }, { id: 'f2', name: 'Plan (final).pdf' }])
    expect(withFiles('Ohne', [])).toBe('Ohne')
    expect(withFiles('', [photo]).startsWith('Angehängte Dateien')).toBe(true)
  })

  it('never lead out of the upload folder', () => {
    for (const text of ['<uploads/f1/../../etc/passwd>', '<uploads/../f1/a>', '<uploads/f1/a\\b>', '<uploads/f1/..>']) expect(filesIn(text)).toEqual([])
  })
})

describe('file names', () => {
  it('stay readable but safe on every device and in git', () => {
    expect(cleanName('Foto 1.jpg')).toBe('Foto 1.jpg')
    expect(cleanName('a/b\\c:d<e>.pdf')).toBe('a_b_c_d_e_.pdf')
    expect(cleanName('..')).toBe('datei')
    expect(cleanName('')).toBe('datei')
    expect(cleanName('.git')).toBe('_git')
    expect(cleanName('Stra\u0308ucher.txt')).toBe('Sträucher.txt')
    const long = cleanName(`${'x'.repeat(300)}.docx`)
    expect(long).toHaveLength(MAX_NAME)
    expect(long.endsWith('.docx')).toBe(true)
  })

  it('fit on every disk, also in other scripts, and are never cut inside a character', () => {
    expect(utf8(cleanName(`${'写'.repeat(300)}.pdf`)).length).toBeLessThanOrEqual(250)
    const smile = cleanName(`${'x'.repeat(MAX_NAME - 5)}😀😀.pdf`)
    expect(() => encodeURIComponent(smile)).not.toThrow()
    expect(smile.endsWith('.pdf')).toBe(true)
  })
})

describe('files between devices', () => {
  it('a photo from the phone reaches the PC through the repo and is opened from the disk there', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const phone = new Files(idbFiles(phoneDb), () => repoOf(fake))
    const file = await phone.add('Foto 1.jpg', 'image/jpeg', new Uint8Array([255, 216, 0, 10]))
    expect(file).toMatchObject({ name: 'Foto 1.jpg', type: 'image/jpeg', size: 4 })
    await phone.upload([file])
    expect(fake.bytes(`uploads/${file.id}/Foto 1.jpg`)).toEqual(new Uint8Array([255, 216, 0, 10]))

    const pc = new Files(onDisk(idbFiles(pcDb)), () => repoOf(fake))
    expect(await pc.place(withFiles('Was ist das?', [file]), 'local')).toBe(`Was ist das?\n\nAngehängte Dateien (mit Read öffnen, auch Bilder und PDFs):\n- /daten/files/${file.id}/Foto 1.jpg`)
    fake.calls = []
    expect(await pc.bytes(file)).toEqual(new Uint8Array([255, 216, 0, 10]))
    expect(fake.calls).toEqual([])
  })

  it('uploads each file only once and nothing it does not have', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(pcDb), () => repo)
    const a = await files.add('a.txt', 'text/plain', utf8('a'))
    const b = await files.add('b.txt', 'text/plain', utf8('b'))
    await files.upload([a, b, photo])
    await files.upload([a, b])
    expect(uploads(fake)).toHaveLength(2)
    expect(fake.history()).toEqual(['ensemble: files', 'test'])
    fake.calls = []
    await files.upload([a, b])
    expect(fake.calls).toEqual([])
  })

  it('a file GitHub refuses for good does not hold up the others', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(pcDb), () => repo)
    const big = await files.add('groß.bin', '', utf8('groß'))
    const small = await files.add('klein.txt', '', utf8('klein'))
    fake.failures.push({ method: 'POST', path: /\/git\/blobs$/, status: 422, message: 'too large', times: 1 })
    await files.upload([big, small])
    expect(uploads(fake)).toEqual([`uploads/${small.id}/klein.txt`])
    fake.calls = []
    await files.upload([big, small])
    expect(fake.writes()).toBe(0)
  })

  it('an upload that fails because of the network is reported and tried again', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(pcDb), () => repo)
    const file = await files.add('a.txt', '', utf8('a'))
    fake.failures.push({ method: 'POST', path: /\/git\/blobs$/, status: 502, times: 1 })
    await expect(files.upload([file])).rejects.toMatchObject({ status: 502 })
    await files.upload([file])
    expect(uploads(fake)).toHaveLength(1)
  })

  it('work in the cloud keeps the reference, the file is in the repo before it starts', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const files = new Files(idbFiles(phoneDb), () => repoOf(fake))
    const file = await files.add('Foto.jpg', 'image/jpeg', utf8('bild'))
    const text = withFiles('Schau', [file])
    expect(await files.place(text, 'cloud')).toBe(text)
    expect(uploads(fake)).toEqual([`uploads/${file.id}/Foto.jpg`])
  })

  it('a file another device cleared from the repo is there again when the cloud needs it', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(pcDb), () => repo)
    const file = await files.add('Foto.jpg', 'image/jpeg', utf8('bild'))
    await files.upload([file])
    fake.write({ uploads: null })
    await repo.pull()
    await files.place(fileMark(file), 'cloud')
    expect(uploads(fake)).toEqual([`uploads/${file.id}/Foto.jpg`])
  })

  it('says so when a file is gone, with and without a repo', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x' })
    for (const repo of [null, repoOf(fake)]) {
      const files = new Files(onDisk(idbFiles(pcDb)), () => repo)
      expect(await files.place('Nimm <uploads/f1/Foto 1.jpg>', 'local')).toBe('Nimm Foto 1.jpg (nicht mehr da)')
      expect(await files.bytes(photo)).toBeNull()
    }
  })

  it('the repo holds what is recent or still worked on, a device keeps all that is shown somewhere', () => {
    const state = {
      messages: byId(message({ id: 'm1', files: [from(3, 'neu.jpg')] }), message({ id: 'm2', files: [from(40, 'alt.jpg')] }), message({ id: 'm3', files: [from(1, 'gelöscht.jpg')], deletedAt: 1 })),
      tasks: byId(task({ id: 't1', files: [from(50, 'fertig.pdf')] }), task({ id: 't2', status: 'saved', files: [from(60, 'gemerkt.pdf')] })),
      jobs: byId(job({ id: 'j1', prompt: withFiles('x', [from(70, 'auftrag.txt')]), notes: fileMark(from(71, 'notiz.txt')) }), job({ id: 'j2', state: 'done', prompt: fileMark(from(72, 'vorbei.txt')) })),
    }
    const { kept, shared } = fileUse(state, now)
    expect(names(shared)).toEqual(['auftrag.txt', 'gemerkt.pdf', 'neu.jpg', 'notiz.txt'])
    expect(names(kept)).toEqual(['alt.jpg', 'auftrag.txt', 'fertig.pdf', 'gemerkt.pdf', 'neu.jpg', 'notiz.txt'])
  })

  it('clears out what nobody needs any more, but nothing from the last days', async () => {
    const [shown, old, gone, fresh] = [from(3, 'gezeigt.jpg'), from(40, 'alt.jpg'), from(20, 'verwaist.jpg'), from(1, 'eben.jpg')]
    const fake = new FakeGitHub({ 'README.md': 'x', 'uploads/fremd/x.txt': 'x', ...Object.fromEntries([shown, old, gone, fresh].map((f) => [`uploads/${f.id}/${f.name}`, 'x'])) })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(pcDb), () => repo)
    for (const f of [shown, old, gone, fresh]) await idbFiles(pcDb).put(f.id, f.name, utf8('x'))
    await files.tidy(fileUse({ messages: byId(message({ files: [shown, old] })), tasks: {}, jobs: {} }, now), now)
    expect((await idbFiles(pcDb).ids()).sort()).toEqual([shown.id, old.id, fresh.id].sort())
    expect(uploads(fake).sort()).toEqual([`uploads/${shown.id}/gezeigt.jpg`, `uploads/${fresh.id}/eben.jpg`, 'uploads/fremd/x.txt'].sort())
  })

  it('asks the repo for a picture once, however many places show it', async () => {
    const fake = new FakeGitHub({ 'README.md': 'x', 'uploads/f1/Foto 1.jpg': 'jpg' })
    const repo = repoOf(fake)
    const files = new Files(idbFiles(phoneDb), () => repo)
    const all = await Promise.all([files.bytes(photo), files.bytes(photo), files.bytes(photo)])
    expect(all.map((b) => b?.length)).toEqual([3, 3, 3])
    expect(fake.calls.filter((c) => c.path.startsWith('/git/blobs/'))).toHaveLength(1)
  })
})
