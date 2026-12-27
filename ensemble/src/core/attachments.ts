import type { Attachment } from './types'

export type FileRef = Pick<Attachment, 'id' | 'name'>

export const MAX_NAME = 80
export const MAX_BYTES = 20 * 1024 * 1024
export const UPLOADS = 'uploads'
const MARK = /<uploads\/([\w-]+)\/(?!\.{1,2}>)([^<>/\\\n]+)>/g
const HEAD = 'Angehängte Dateien (mit Read öffnen, auch Bilder und PDFs):'

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  html: 'text/html',
}

export const typeOf = (name: string): string => TYPES[/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? ''] ?? ''
export const isOffice = (name: string): boolean => /\.(?:pptx|pptm|ppsx|docx|docm|xlsx|xlsm)$/i.test(name)

export const uploadPath = (f: FileRef) => `${UPLOADS}/${f.id}/${f.name}`
export const fileMark = (f: FileRef) => `<${uploadPath(f)}>`

export function withFiles(text: string, files: FileRef[] = []): string {
  if (!files.length) return text
  return [text, [HEAD, ...files.map((f) => `- ${fileMark(f)}`)].join('\n')].filter(Boolean).join('\n\n')
}

export const filesIn = (text: string): FileRef[] => [...text.matchAll(MARK)].map(([, id, name]) => ({ id, name }))
export const replaceFiles = (text: string, by: (f: FileRef) => string) => text.replace(MARK, (_, id: string, name: string) => by({ id, name }))

export function cleanName(name: string): string {
  const safe = name.normalize().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.git$/i, '_git')
  if (/^\.*$/.test(safe)) return 'datei'
  const ext = /\.\w{1,12}$/.exec(safe)?.[0] ?? ''
  return safe.length > MAX_NAME ? safe.slice(0, MAX_NAME - ext.length).replace(/[\ud800-\udbff]$/, '') + ext : safe
}
