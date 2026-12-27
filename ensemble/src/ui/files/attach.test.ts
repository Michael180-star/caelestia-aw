import { beforeEach, describe, expect, it } from 'vitest'
import type { Ensemble } from '../../core/app'
import { MAX_BYTES } from '../../core/attachments'
import { store } from '../../core/store'
import type { Attachment } from '../../core/types'
import type { Platform } from '../../platform/types'
import type { Session } from '../learn/session'
import { BLANK, CHAT, LEARN, NEW, ui } from '../state'
import { attach, dropTarget, MAX_FILES, pasted, receive } from './attach'

const added: { name: string; type: string; data: Uint8Array }[] = []
let refuse: string | null = null

function app(over: Partial<Platform> = {}): Ensemble {
  const files = {
    add: async (name: string, type: string, data: Uint8Array): Promise<Attachment> => {
      if (name === refuse) throw new Error('Platte voll')
      added.push({ name, type, data })
      return { id: `f${added.length}`, name, type, size: data.length }
    },
  }
  return { files, platform: { kind: 'web', ...over } } as unknown as Ensemble
}

const pc = { kind: 'desktop', pc: { pathFor: (f: File) => (f.name === 'image.png' ? '' : `/home/alex/${f.name}`) } } as unknown as Partial<Platform>
const file = (name: string, size = 3, type = '') => new File([new Uint8Array(size)], name, { type })
const names = (key: string) => (ui.get().drafts[key]?.files ?? []).map((f) => f.name)
const clipboard = (texts: Record<string, string>, files: File[]) =>
  ({ getData: (type: string) => texts[type] ?? '', items: files.map((f) => ({ kind: 'file', getAsFile: () => f, webkitGetAsEntry: () => null })) }) as unknown as DataTransfer

beforeEach(() => {
  added.length = 0
  refuse = null
  store.set((s) => ({ settings: { ...s.settings, language: 'de' } }))
  ui.set({ tab: 'chat', screen: null, taskId: null, newTask: false, drafts: {}, toast: null, ask: null, voice: false, camera: null, viewer: null, study: null, newTopic: null, learn: null })
})

describe('attaching files', () => {
  it('shows what is on its way and keeps the order', async () => {
    const done = attach(app(), CHAT, [{ file: file('a.pdf', 4, 'application/pdf') }, { file: file('b.txt') }])
    expect(ui.get().drafts[CHAT].loading).toHaveLength(2)
    await done
    expect(ui.get().drafts[CHAT]).toMatchObject({ text: '', loading: [] })
    expect(names(CHAT)).toEqual(['a.pdf', 'b.txt'])
    expect(added[0]).toEqual({ name: 'a.pdf', type: 'application/pdf', data: new Uint8Array(4) })
  })

  it('adds to what is already there and stops at the limit', async () => {
    ui.edit(CHAT, { text: 'Schau mal' })
    await attach(app(), CHAT, [{ file: file('0.txt') }])
    await attach(app(), CHAT, Array.from({ length: MAX_FILES }, (_, i) => ({ file: file(`${i + 1}.txt`) })))
    expect(names(CHAT)).toEqual(Array.from({ length: MAX_FILES }, (_, i) => `${i}.txt`))
    expect(ui.get().drafts[CHAT].text).toBe('Schau mal')
    expect(ui.get().toast?.text).toContain(String(MAX_FILES))
  })

  it('writes the path of folders and huge files into the text on the PC', async () => {
    ui.edit(CHAT, { text: 'Sortier das:' })
    await attach(app(pc), CHAT, [{ file: file('Rechnungen'), folder: true }, { file: file('film.mp4', MAX_BYTES + 1) }, { file: file('klein.txt') }])
    expect(ui.get().drafts[CHAT].text).toBe('Sortier das:\n/home/alex/Rechnungen\n/home/alex/film.mp4\n')
    expect(names(CHAT)).toEqual(['klein.txt'])
    expect(ui.get().toast?.text).toContain('film.mp4')
  })

  it('says so when there is no path to give', async () => {
    await attach(app(), CHAT, [{ file: file('film.mp4', MAX_BYTES + 1) }])
    expect(ui.get().toast?.text).toContain('film.mp4')
    await attach(app(pc), CHAT, [{ file: file('image.png', MAX_BYTES + 1) }])
    expect(ui.get().toast?.text).toContain('image.png')
    expect(ui.get().drafts[CHAT]).toEqual(BLANK)
    await attach(app(), CHAT, [{ file: file('Ordner'), folder: true }])
    expect(ui.get().toast?.text).toMatch(/Ordner/)
    expect(ui.get().drafts[CHAT]).toEqual(BLANK)
  })

  it('goes on after a file that cannot be stored', async () => {
    refuse = 'a.txt'
    await attach(app(), CHAT, [{ file: file('a.txt') }, { file: file('b.txt') }])
    expect(names(CHAT)).toEqual(['b.txt'])
    expect(ui.get().drafts[CHAT].loading).toEqual([])
    expect(ui.get().toast?.text).toContain('Platte voll')
  })

  it('leaves a new draft alone when the old one is gone meanwhile', async () => {
    ui.openTask()
    const done = attach(app(), NEW, [{ file: file('a.txt') }, { file: file('b.txt') }])
    ui.openTask({ text: 'Etwas anderes' })
    await done
    expect(ui.get().drafts[NEW]).toEqual({ ...BLANK, text: 'Etwas anderes' })
  })
})

describe('where dropped files go', () => {
  it('takes the topmost open input', () => {
    expect(dropTarget(ui.get())).toBe(CHAT)
    ui.set({ tab: 'tasks' })
    expect(dropTarget(ui.get())).toBe(NEW)
    ui.set({ tab: 'chat', taskId: 't1' })
    expect(dropTarget(ui.get())).toBe('t1')
    ui.openTask()
    expect(dropTarget(ui.get())).toBe(NEW)
  })

  it('takes nothing where no input would show it', () => {
    ui.set({ screen: 'settings' })
    expect(dropTarget(ui.get())).toBeNull()
    ui.set({ screen: null, voice: true })
    expect(dropTarget(ui.get())).toBeNull()
  })

  it('takes nothing while a round is on, and files for a new topic in its form', () => {
    ui.set({ screen: 'learn', newTopic: {} })
    expect(dropTarget(ui.get())).toBe(LEARN)
    ui.set({ study: {} as Session })
    expect(dropTarget(ui.get())).toBeNull()
  })

  it('starts a new topic with files dropped on the learning pages', async () => {
    store.set({ subjects: { f1: { id: 'f1', name: 'AC', createdAt: 1, updatedAt: 1 } }, sets: { l1: { id: 'l1', subject: 'f1', title: 'Puffer', sources: [], sheet: '', tasks: [], createdAt: 1, updatedAt: 1 } } })
    ui.set({ screen: 'learn' })
    await receive(app(), [{ file: file('a.pdf') }])
    expect(ui.get().newTopic).toEqual({})
    expect(names(LEARN)).toEqual(['a.pdf'])
    ui.set({ newTopic: null, learn: { type: 'subject', id: 'f1' } })
    await receive(app(), [{ file: file('b.pdf') }])
    expect(ui.get().newTopic).toEqual({ subject: 'AC' })
    ui.set({ newTopic: null, learn: { type: 'set', id: 'l1' } })
    await receive(app(), [{ file: file('c.pdf') }])
    expect(ui.get().newTopic).toEqual({ subject: 'AC', topic: 'Puffer' })
    expect(names(LEARN)).toEqual(['c.pdf'])
  })

  it('opens the form for a new task on the task list and keeps an open one', async () => {
    ui.set({ tab: 'tasks' })
    await receive(app(), [{ file: file('a.txt') }])
    expect(ui.get().newTask).toBe(true)
    ui.edit(NEW, { text: 'Lies das' })
    await receive(app(), [{ file: file('b.txt') }])
    expect(ui.get().drafts[NEW].text).toBe('Lies das')
    expect(names(NEW)).toEqual(['a.txt', 'b.txt'])
  })
})

describe('pasting', () => {
  it('takes images and copied files, but not the picture that comes with copied text', () => {
    const png = file('image.png')
    expect(pasted(clipboard({}, [png]))).toEqual([{ file: png, folder: false }])
    expect(pasted(clipboard({ 'text/html': '<img src="x">' }, [png]))).toHaveLength(1)
    expect(pasted(clipboard({ 'text/plain': '/home/alex/a.pdf' }, [file('a.pdf')]))).toHaveLength(1)
    expect(pasted(clipboard({ 'text/plain': 'A1\tB1', 'text/html': '<table>' }, [png]))).toEqual([])
  })
})
