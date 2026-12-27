import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileStore, TeamsBar, TeamsBridge, TeamsPick } from '../../platform/types'
import { MAX_BYTES } from '../attachments'
import { Files } from '../files'
import { initialState, store } from '../store'
import { addSubject } from './actions'
import { freshIn, LOOK_MS, Material, withCopies } from './material'
import { TeamsError, type Place, type TeamsFile } from './teams'
import type { StudySubject } from './types'

const NOW = new Date('2027-01-13T16:20:00').getTime()
const place: Place = { host: 'testschule.sharepoint.com', web: '/sites/chemie', path: '/sites/chemie/Dokumente', name: '2A Chemie' }
const bar = {} as TeamsBar
const file = (name: string, at = '2027-01-08T08:00:00Z', size = 1000): TeamsFile => ({ path: `${place.path}/${name}`, name, folder: '', size, at })
const slide = zipSync({
  'ppt/presentation.xml': strToU8('<p:presentation><p:sldId r:id="rId1"/></p:presentation>'),
  'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="slide" Target="slides/slide1.xml"/></Relationships>'),
  'ppt/slides/slide1.xml': strToU8('<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Säuren</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'),
})

class FakeTeams implements TeamsBridge {
  files: TeamsFile[] = [file('Alt.pdf')]
  problem: TeamsError | null = null
  picked: Place | null = place
  listed = 0
  loaded: string[] = []
  out = 0
  async pick(): Promise<TeamsPick | null> {
    return this.picked && { place: this.picked, listing: { files: this.files, skipped: 0, cut: false } }
  }
  async list() {
    this.listed++
    if (this.problem) throw this.problem
    return { files: this.files, skipped: 0, cut: false }
  }
  async load(_place: Place, path: string) {
    this.loaded.push(path)
    if (path.endsWith('weg.pdf')) throw new TeamsError('gone')
    return path.endsWith('.pptx') ? slide : strToU8(path)
  }
  async signOut() {
    this.out++
  }
}

function memory(): FileStore {
  const data = new Map<string, Uint8Array>()
  return {
    put: async (id, name, bytes) => void data.set(`${id}/${name}`, bytes),
    get: async (id, name) => data.get(`${id}/${name}`) ?? null,
    ids: async () => [...data.keys()].map((key) => key.split('/')[0]),
    remove: async () => undefined,
    path: async (id, name) => (data.has(`${id}/${name}`) ? `/pc/${id}/${name}` : null),
  }
}

let teams: FakeTeams
let files: Files
let news: [string, string[]][]
let material: Material
let id: string
const subject = (): StudySubject => store.get().subjects[id]
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  store.set(initialState(), true)
  id = addSubject('AC').id
  teams = new FakeTeams()
  files = new Files(memory(), () => null)
  news = []
  material = new Material({ teams, files, news: (s, list) => news.push([s.name, list.map((f) => f.name)]) })
})

afterEach(() => vi.useRealTimers())

describe('a folder in Teams', () => {
  it('belongs to a subject, and what is in it at the start is not new', async () => {
    expect(await material.connect(id, null, bar)).toBe(true)
    expect(subject().folder).toMatchObject(place)
    expect(store.get().shelves[id]).toMatchObject({ files: teams.files, at: NOW })
    expect(freshIn(subject(), store.get().shelves[id])).toEqual([])
    expect(teams.listed).toBe(0)
  })

  it('keeps what is new when the same folder comes back after signing in again', async () => {
    await material.connect(id, null, bar)
    teams.files = [file('Neu.pptx'), ...teams.files]
    store.set({ shelfStatus: { [id]: 'login' } })
    await material.connect(id, subject().folder!, bar)
    expect(freshIn(subject(), store.get().shelves[id]).map((f) => f.name)).toEqual(['Neu.pptx'])
    expect(store.get().shelfStatus).toEqual({})
    teams.picked = { ...place, path: `${place.path}/Puffer`, name: 'Puffer' }
    await material.connect(id, null, bar)
    expect([subject().folder?.name, freshIn(subject(), store.get().shelves[id])]).toEqual(['Puffer', []])
  })

  it('can be picked first and given to a subject afterwards', async () => {
    const pick = await material.pick(null, bar)
    expect(subject().folder).toBeUndefined()
    material.link(id, pick!)
    expect([subject().folder?.name, freshIn(subject(), store.get().shelves[id])]).toEqual(['2A Chemie', []])
  })

  it('stays as it was when the window is closed', async () => {
    teams.picked = null
    expect(await material.connect(id, null, bar)).toBe(false)
    expect(subject().folder).toBeUndefined()
  })

  it('can be let go, with the sign-in or without it', async () => {
    await material.connect(id, null, bar)
    material.disconnect(id)
    expect([subject().folder, store.get().shelves[id], teams.out]).toEqual([undefined, undefined, 0])
    await material.connect(id, null, bar)
    await material.signOut()
    expect([subject().folder?.name, store.get().shelves[id], store.get().shelfStatus[id], teams.out]).toEqual(['2A Chemie', undefined, 'login', 1])
  })
})

describe('looking for new files', () => {
  beforeEach(() => material.connect(id, null, bar))

  it('happens every few hours and tells about each file once', async () => {
    await material.refresh(LOOK_MS)
    expect(teams.listed).toBe(0)
    later(LOOK_MS)
    teams.files = [file('Neu.pptx'), ...teams.files]
    await material.refresh(LOOK_MS)
    expect(news).toEqual([['AC', ['Neu.pptx']]])
    expect(freshIn(subject(), store.get().shelves[id]).map((f) => f.name)).toEqual(['Neu.pptx'])
    later(LOOK_MS)
    teams.files = [file('Noch eins.pdf'), ...teams.files]
    await material.refresh(LOOK_MS)
    expect(news).toEqual([['AC', ['Neu.pptx']], ['AC', ['Noch eins.pdf']]])
    expect(freshIn(subject(), store.get().shelves[id])).toHaveLength(2)
  })

  it('does not tell again after a restart, but still shows them as new', async () => {
    later(LOOK_MS)
    teams.files = [file('Neu.pptx'), ...teams.files]
    await material.refresh(LOOK_MS)
    store.set({ shelves: {}, shelfStatus: {} })
    await new Material({ teams, files, news: (s, list) => news.push([s.name, list.map((f) => f.name)]) }).refresh(LOOK_MS)
    expect(news).toHaveLength(1)
    expect(freshIn(subject(), store.get().shelves[id])).toHaveLength(1)
  })

  it('takes a changed file as new and forgets files that are gone', async () => {
    later(LOOK_MS)
    teams.files = [file('Alt.pdf', '2027-01-12T09:00:00Z')]
    await material.refresh(LOOK_MS)
    expect(freshIn(subject(), store.get().shelves[id]).map((f) => f.name)).toEqual(['Alt.pdf'])
    material.seen(id, teams.files)
    expect(freshIn(subject(), store.get().shelves[id])).toEqual([])
    expect(subject().folder).toMatchObject({ seen: [expect.any(String)], told: [] })
  })

  it('leaves the synced data alone when nothing is new', async () => {
    const before = subject()
    later(LOOK_MS)
    await material.refresh(LOOK_MS)
    expect(teams.listed).toBe(1)
    expect(subject()).toBe(before)
  })

  it('says why it could not look and waits before the next try', async () => {
    later(LOOK_MS)
    teams.problem = new TeamsError('offline')
    await material.refresh(LOOK_MS)
    expect(store.get().shelfStatus[id]).toBe('offline')
    expect(store.get().shelves[id].files).toHaveLength(1)
    await material.refresh(LOOK_MS)
    expect(teams.listed).toBe(1)
    later(15 * 60_000)
    teams.problem = null
    await material.refresh(LOOK_MS)
    expect(store.get().shelfStatus[id]).toBeUndefined()
    expect(teams.listed).toBe(2)
  })

  it('looks at once when asked to', async () => {
    await material.refresh(0, id)
    expect(teams.listed).toBe(1)
  })
})

describe('taking files', () => {
  beforeEach(() => material.connect(id, null, bar))

  it('puts them into the store and says which did not come', async () => {
    const steps: number[] = []
    const { files: got, missed } = await material.take(id, [file('Blatt.pdf'), file('weg.pdf'), file('Bild.PNG')], (n) => steps.push(n))
    expect(steps).toEqual([1, 2, 3])
    expect(got.map((f) => [f.name, f.type])).toEqual([['Blatt.pdf', 'application/pdf'], ['Bild.PNG', 'image/png']])
    expect(missed).toEqual(['weg.pdf'])
    expect(new TextDecoder().decode((await files.bytes(got[0]))!)).toBe(`${place.path}/Blatt.pdf`)
  })

  it('keeps only the text of huge slides and leaves other huge files', async () => {
    const { files: got, missed } = await material.take(id, [file('Groß.pptx', undefined, MAX_BYTES + 1), file('Scan.pdf', undefined, MAX_BYTES + 1)])
    expect(got.map((f) => f.name)).toEqual(['Groß.pptx.md'])
    expect(missed).toEqual(['Scan.pdf'])
    expect(teams.loaded).toEqual([`${place.path}/Groß.pptx`])
  })

  it('gives up when the sign-in is over', async () => {
    teams.load = async () => {
      throw new TeamsError('login')
    }
    await expect(material.take(id, [file('a.pdf'), file('b.pdf')])).rejects.toThrow('login')
    expect(store.get().shelfStatus[id]).toBe('login')
  })
})

describe('Claude asks for material', () => {
  const ask = (input: Record<string, unknown>) => {
    later(2 * 60_000)
    return material.answer(input)
  }

  it('sees what is there, newest first, and what is new', async () => {
    await material.connect(id, null, bar)
    teams.files = [{ ...file('Titration.pptx', '2027-01-12T08:00:00Z', 2_400_000), folder: 'Puffer', path: `${place.path}/Puffer/Titration.pptx` }, ...teams.files]
    expect(await ask({ subject: 'ac' })).toBe(
      [
        'Stoff zu „AC“ in Teams, Ordner „2A Chemie“, das Neueste zuerst:',
        '- Puffer/Titration.pptx (12.1.2027, 2,3 MB, neu)\n- Alt.pdf (8.1.2027, 1 KB)',
        'Hol dir mit files, was du brauchst.',
      ].join('\n\n'),
    )
    expect(await ask({ subject: 'AC', search: 'puffer' })).not.toContain('Alt.pdf')
    expect(await ask({ subject: 'AC', search: 'gibt es nicht' })).toContain('Nichts davon passt')
  })

  it('gets files onto this PC, with a text copy of the slides', async () => {
    await material.connect(id, null, bar)
    teams.files = [{ ...file('Titration.pptx'), folder: 'Puffer', path: `${place.path}/Puffer/Titration.pptx` }, file('weg.pdf'), ...teams.files]
    const text = await ask({ subject: 'AC', files: 'puffer/titration.pptx; Alt.pdf; weg.pdf; Fehlt.pdf' })
    expect(text).toMatch(/^Liegt auf diesem PC:\n- \/pc\/f\w+\/Titration\.pptx\n- \/pc\/f\w+\/Titration\.pptx\.md\n- \/pc\/f\w+\/Alt\.pdf\n\nNicht geholt: weg\.pdf, fehlt\.pdf\.$/)
    expect(freshIn(subject(), store.get().shelves[id]).map((f) => f.name)).toEqual(['weg.pdf'])
  })

  it('hears what is missing', async () => {
    expect(await ask({ subject: 'AC' })).toBe('Fehler: Zu „AC“ ist kein Ordner aus Teams verbunden. Dein Mensch verbindet ihn in Ensemble unter „Lernen“ beim Fach.')
    await material.connect(id, null, bar)
    expect(await ask({ subject: 'Physik' })).toBe('Fehler: Zu „Physik“ ist kein Ordner aus Teams verbunden. Verbunden ist: AC. Dein Mensch verbindet ihn in Ensemble unter „Lernen“ beim Fach.')
    teams.problem = new TeamsError('login')
    expect(await ask({ subject: 'AC' })).toBe('Fehler: Die Anmeldung bei Teams ist abgelaufen. Dein Mensch meldet sich in Ensemble unter „Lernen“ beim Fach neu an.')
  })
})

describe('text copies', () => {
  it('are added for Office files that have none', async () => {
    const deck = await files.add('Säuren.pptx', '', slide)
    const pdf = await files.add('Blatt.pdf', 'application/pdf', strToU8('%PDF'))
    const broken = await files.add('kaputt.docx', '', strToU8('kein Zip'))
    const all = await withCopies(files, [deck, pdf, broken])
    expect(all.map((f) => f.name)).toEqual(['Säuren.pptx', 'Säuren.pptx.md', 'Blatt.pdf', 'kaputt.docx'])
    expect(new TextDecoder().decode((await files.bytes(all[1]))!)).toContain('- Säuren')
    expect(await withCopies(files, all)).toEqual(all)
  })
})
