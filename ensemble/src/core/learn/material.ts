import type { TeamsBar, TeamsBridge, TeamsPick } from '../../platform/types'
import { fileMark, isOffice, MAX_BYTES, typeOf } from '../attachments'
import type { Files } from '../files'
import { store } from '../store'
import type { Attachment } from '../types'
import { findSubject, patchSubject } from './actions'
import { subjectsOf } from './progress'
import { TeamsError, type Listing, type Place, type TeamsFile, type TeamsProblem } from './teams'
import type { StudySubject } from './types'

export interface Shelf extends Listing {
  at: number
}

interface Deps {
  teams?: TeamsBridge
  files: Files
  news(subject: StudySubject, files: TeamsFile[]): void
}

export const LOOK_MS = 3 * 3_600_000
const RECENT_MS = 60_000
const SHOWN = 120
const AGAIN_MS: Record<TeamsProblem, number> = { offline: 10 * 60_000, login: LOOK_MS, blocked: LOOK_MS, gone: LOOK_MS }

function markOf({ path, at }: TeamsFile): string {
  let hash = 0x811c9dc5
  for (const c of `${path}|${at}`) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193)
  return (hash >>> 0).toString(36)
}

const samePlace = (a: Place | undefined, b: Place) => a?.host === b.host && a.path === b.path
const reasonOf = (err: unknown): TeamsProblem => (err instanceof TeamsError ? err.reason : 'offline')

export function freshIn(subject: StudySubject, shelf: Shelf | undefined): TeamsFile[] {
  const seen = new Set(subject.folder?.seen)
  return subject.folder ? (shelf?.files ?? []).filter((f) => !seen.has(markOf(f))) : []
}

const WHY: Record<TeamsProblem, string> = {
  login: 'Die Anmeldung bei Teams ist abgelaufen. Dein Mensch meldet sich in Ensemble unter „Lernen“ beim Fach neu an.',
  blocked: 'Das Schulkonto darf diesen Ordner in Teams nicht lesen.',
  gone: 'Den Ordner gibt es in Teams nicht mehr. Dein Mensch wählt ihn in Ensemble unter „Lernen“ beim Fach neu aus.',
  offline: 'Teams ist gerade nicht erreichbar.',
}

const sizeText = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)
const shortPath = ({ folder, name }: TeamsFile) => (folder ? `${folder}/${name}` : name)
const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

async function copyOf(files: Files, name: string, bytes: Uint8Array): Promise<Attachment | null> {
  const { officeText } = await import('./office')
  const text = officeText(name, bytes)
  return text === null ? null : files.add(`${name}.md`, 'text/markdown', new TextEncoder().encode(text))
}

export async function withCopies(files: Files, list: Attachment[]): Promise<Attachment[]> {
  const names = new Set(list.map((f) => f.name))
  const all: Attachment[] = []
  for (const file of list) {
    all.push(file)
    const bytes = isOffice(file.name) && !names.has(`${file.name}.md`) ? await files.bytes(file).catch(() => null) : null
    const copy = bytes && (await copyOf(files, file.name, bytes))
    if (copy) all.push(copy)
  }
  return all
}

export class Material {
  private nextAt: Record<string, number> = {}

  constructor(private deps: Deps) {}

  get here(): boolean {
    return !!this.deps.teams
  }

  async pick(from: Place | null, bar: TeamsBar): Promise<TeamsPick | null> {
    const pick = await this.deps.teams?.pick(from, bar)
    if (!pick) return null
    this.nextAt = {}
    for (const id of Object.keys(store.get().shelfStatus)) this.settle(id, null)
    return pick
  }

  link(id: string, { place, listing }: TeamsPick): void {
    this.put(id, listing)
    if (!samePlace(store.get().subjects[id]?.folder, place)) patchSubject(id, { folder: { ...place, seen: listing.files.map(markOf), told: [] } })
  }

  async connect(id: string, from: Place | null, bar: TeamsBar): Promise<boolean> {
    const pick = await this.pick(from, bar)
    if (!pick || !store.get().subjects[id]) return false
    this.link(id, pick)
    return true
  }

  disconnect(id: string): void {
    this.clear(id)
    this.settle(id, null)
    patchSubject(id, { folder: undefined })
  }

  async signOut(): Promise<void> {
    await this.deps.teams?.signOut()
    for (const { id, folder } of subjectsOf(store.get())) {
      if (!folder) continue
      this.clear(id)
      this.nextAt[id] = Date.now() + LOOK_MS
      this.settle(id, 'login')
    }
  }

  async refresh(maxAge: number, only?: string): Promise<void> {
    if (!this.deps.teams) return
    for (const { id, folder } of subjectsOf(store.get())) if (folder && (!only || id === only)) await this.look(id, folder, maxAge)
  }

  private async look(id: string, place: Place, maxAge: number) {
    const now = Date.now()
    const { shelves, shelfStatus } = store.get()
    if (shelfStatus[id] === 'loading' || (maxAge && (now < (this.nextAt[id] ?? 0) || now - (shelves[id]?.at ?? 0) < maxAge))) return
    this.settle(id, 'loading')
    try {
      const listing = await this.deps.teams!.list({ host: place.host, web: place.web, path: place.path, name: place.name })
      this.put(id, listing)
      this.settle(id, null)
      this.tell(id)
    } catch (err) {
      const reason = reasonOf(err)
      this.nextAt[id] = now + AGAIN_MS[reason]
      this.settle(id, reason)
    }
  }

  private tell(id: string) {
    const { subjects, shelves } = store.get()
    const { folder } = subjects[id]
    if (!folder) return
    const told = new Set(folder.told)
    const fresh = freshIn(subjects[id], shelves[id])
    const news = fresh.filter((f) => !told.has(markOf(f)))
    if (!news.length) return
    patchSubject(id, { folder: { ...folder, told: fresh.map(markOf) } })
    this.deps.news(subjects[id], news)
  }

  seen(id: string, files: TeamsFile[]): void {
    const { subjects, shelves } = store.get()
    const folder = subjects[id]?.folder
    if (!folder) return
    const seen = new Set([...folder.seen, ...files.map(markOf)])
    const here = (shelves[id]?.files ?? []).map(markOf)
    patchSubject(id, { folder: { ...folder, seen: here.filter((m) => seen.has(m)), told: (folder.told ?? []).filter((m) => !seen.has(m)) } })
  }

  async take(id: string, wanted: TeamsFile[], step?: (done: number) => void): Promise<{ files: Attachment[]; missed: string[] }> {
    const place = store.get().subjects[id]?.folder
    const files: Attachment[] = []
    const missed: string[] = []
    for (const file of place ? wanted : []) {
      const got = file.size > MAX_BYTES && !isOffice(file.name) ? null : await this.fetch(id, place!, file)
      if (got) files.push(got)
      else missed.push(file.name)
      step?.(files.length + missed.length)
    }
    return { files, missed }
  }

  private async fetch(id: string, place: Place, { name, path, size }: TeamsFile): Promise<Attachment | null> {
    try {
      const bytes = await this.deps.teams!.load({ host: place.host, web: place.web, path: place.path, name: place.name }, path)
      return await (Math.max(size, bytes.length) > MAX_BYTES ? copyOf(this.deps.files, name, bytes) : this.deps.files.add(name, typeOf(name), bytes))
    } catch (err) {
      const reason = reasonOf(err)
      if (reason !== 'login' && reason !== 'offline') return null
      this.settle(id, reason)
      throw err
    }
  }

  async answer(input: Record<string, unknown>): Promise<string> {
    const name = words(input.subject)
    const subject = findSubject(name)
    if (!subject?.folder) {
      const others = subjectsOf(store.get()).filter((s) => s.folder).map((s) => s.name)
      const known = others.length ? ` Verbunden ${others.length === 1 ? 'ist' : 'sind'}: ${others.join(', ')}.` : ''
      return `Fehler: Zu „${subject?.name ?? name}“ ist kein Ordner aus Teams verbunden.${known} Dein Mensch verbindet ihn in Ensemble unter „Lernen“ beim Fach.`
    }
    const old = store.get()
    if (old.shelfStatus[subject.id] || Date.now() - (old.shelves[subject.id]?.at ?? 0) > RECENT_MS) await this.refresh(0, subject.id)
    const { shelves, shelfStatus } = store.get()
    const problem = shelfStatus[subject.id]
    if (problem && problem !== 'loading') return `Fehler: ${WHY[problem]}`
    const files = shelves[subject.id]?.files ?? []
    const wanted = words(input.files).split(/[;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    return wanted.length ? this.bring(subject, files, wanted) : this.overview(subject, files, words(input.search))
  }

  private overview(subject: StudySubject, files: TeamsFile[], search: string): string {
    const fresh = new Set(freshIn(subject, store.get().shelves[subject.id]))
    const found = files.filter((f) => shortPath(f).toLowerCase().includes(search.toLowerCase()))
    if (!found.length) return files.length ? 'Nichts davon passt zur Suche. Ohne search kommt die ganze Liste.' : 'In dem Ordner liegt noch nichts, was sich lesen lässt.'
    const lines = found.slice(0, SHOWN).map((f) => `- ${shortPath(f)} (${[f.at && new Date(f.at).toLocaleDateString('de-AT'), sizeText(f.size), fresh.has(f) && 'neu'].filter(Boolean).join(', ')})`)
    const rest = found.length - lines.length
    return [`Stoff zu „${subject.name}“ in Teams, Ordner „${subject.folder!.name}“, das Neueste zuerst:`, lines.join('\n'), rest > 0 && `Und ${rest} weitere. Mit search grenzt du ein.`, 'Hol dir mit files, was du brauchst.'].filter(Boolean).join('\n\n')
  }

  private async bring(subject: StudySubject, files: TeamsFile[], wanted: string[]): Promise<string> {
    const found = wanted.map((path) => files.find((f) => shortPath(f).toLowerCase() === path) ?? files.find((f) => f.name.toLowerCase() === path))
    const chosen = [...new Set(found.filter((f) => f !== undefined))]
    try {
      const { files: got, missed } = await this.take(subject.id, chosen)
      this.seen(subject.id, chosen.filter((f) => !missed.includes(f.name)))
      const paths = await Promise.all((await withCopies(this.deps.files, got)).map((f) => this.deps.files.place(fileMark(f), 'local')))
      const lost = [...missed, ...found.flatMap((f, i) => (f ? [] : [wanted[i]]))]
      return [paths.length && `Liegt auf diesem PC:\n${paths.map((p) => `- ${p}`).join('\n')}`, lost.length && `Nicht geholt: ${lost.join(', ')}.`].filter(Boolean).join('\n\n')
    } catch (err) {
      return `Fehler: ${WHY[reasonOf(err)]}`
    }
  }

  private put(id: string, listing: Listing) {
    store.set((s) => ({ shelves: { ...s.shelves, [id]: { ...listing, at: Date.now() } } }))
  }

  private clear(id: string) {
    const { [id]: _gone, ...shelves } = store.get().shelves
    store.set({ shelves })
  }

  private settle(id: string, status: TeamsProblem | 'loading' | null) {
    const { [id]: old, ...rest } = store.get().shelfStatus
    if (old !== (status ?? undefined)) store.set({ shelfStatus: status ? { ...rest, [id]: status } : rest })
  }
}
