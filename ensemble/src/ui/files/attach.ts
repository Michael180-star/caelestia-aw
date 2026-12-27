import type { Ensemble } from '../../core/app'
import { MAX_BYTES } from '../../core/attachments'
import { uid } from '../../core/ids'
import { store } from '../../core/store'
import type { Attachment } from '../../core/types'
import { translate, type Translate } from '../../i18n'
import { CHAT, LEARN, NEW, ui, type Topic, type UiState } from '../state'
import { smallerPhoto } from './photo'

export interface Incoming {
  file: File
  folder?: boolean
}

export const MAX_FILES = 20

const t: Translate = (key, vars) => translate(store.get().settings.language, key, vars)

export const incoming = (data: DataTransfer): Incoming[] =>
  [...data.items].flatMap((item) => {
    const file = item.kind === 'file' ? item.getAsFile() : null
    return file ? [{ file, folder: !!item.webkitGetAsEntry()?.isDirectory }] : []
  })

// Office-Programme legen zum kopierten Text ein Bild davon dazu.
export const pasted = (data: DataTransfer): Incoming[] => (data.getData('text/plain') && data.getData('text/html') ? [] : incoming(data))

export function dropTarget(s: UiState): string | null {
  if (s.ask || s.voice || s.camera || s.viewer || s.study || s.folder || s.linking) return null
  if (s.newTopic) return LEARN
  if (s.newTask) return NEW
  if (s.taskId) return s.taskId
  if (s.screen) return s.screen === 'learn' && s.learn?.type !== 'guide' ? LEARN : null
  return s.tab === 'chat' ? CHAT : NEW
}

function topicHere(): Topic {
  const { learn } = ui.get()
  const { sets, subjects } = store.get()
  const set = learn?.type === 'set' ? sets[learn.id] : undefined
  const subject = subjects[set?.subject ?? (learn?.type === 'subject' ? learn.id : '')]?.name
  return { ...(subject ? { subject } : {}), ...(set ? { topic: set.title } : {}) }
}

export async function receive(app: Ensemble, items: Incoming[]): Promise<void> {
  const key = dropTarget(ui.get())
  if (!key || !items.length) return
  if (key === NEW && !ui.get().newTask) ui.openTask()
  if (key === LEARN && !ui.get().newTopic) ui.openTopic(topicHere())
  await attach(app, key, items)
}

export async function attach(app: Ensemble, key: string, items: Incoming[]): Promise<void> {
  const { files, loading } = ui.draft(key)
  const taken = items.slice(0, MAX_FILES - files.length - loading.length).map((item) => ({ ...item, id: uid('l') }))
  if (taken.length < items.length) ui.toast(t('files.tooMany', { n: MAX_FILES }))
  ui.edit(key, { loading: [...loading, ...taken.map((x) => x.id)] })
  for (const { id, ...item } of taken) {
    const got = await take(app, item).catch((e: unknown) => {
      ui.toast(t('files.failed', { name: item.file.name, error: e instanceof Error ? e.message : String(e) }))
      return null
    })
    const draft = ui.draft(key)
    if (!draft.loading.includes(id)) continue
    ui.edit(key, {
      loading: draft.loading.filter((x) => x !== id),
      files: got && typeof got === 'object' ? [...draft.files, got] : draft.files,
      text: typeof got === 'string' ? [draft.text.trimEnd(), got, ''].filter((line, i) => line || i === 2).join('\n') : draft.text,
    })
  }
}

async function take({ platform, files }: Ensemble, { file, folder }: Incoming): Promise<Attachment | string | null> {
  const { name } = file
  const data = (folder || platform.kind === 'desktop' ? null : await smallerPhoto(file)) ?? file
  if (!folder && data.size <= MAX_BYTES) return files.add(name, file.type, new Uint8Array(await data.arrayBuffer()))
  const path = platform.pc?.pathFor(file)
  ui.toast(t(path ? 'files.asPath' : folder ? 'files.noFolder' : 'files.tooLarge', { name }))
  return path || null
}
