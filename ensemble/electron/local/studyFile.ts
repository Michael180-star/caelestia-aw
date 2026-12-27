import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

const MAX = 2 * 1024 * 1024

export async function withStudyFile(name: string, input: Record<string, unknown>, cwd: string): Promise<Record<string, unknown> | string> {
  const { file, ...rest } = input
  if (name !== 'save_study_set' || typeof file !== 'string' || !file.trim() || rest.text) return input
  const path = resolve(cwd, file.trim())
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return `Fehler: Die Datei ${file} gibt es nicht.`
  if (info.size > MAX) return `Fehler: Die Datei ${file} ist größer als 2 MB. Das ist kein Lernset.`
  return { ...rest, text: await readFile(path, 'utf8') }
}
