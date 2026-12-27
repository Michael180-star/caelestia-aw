import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ensemble } from '../../core/app'
import { MAX_BYTES } from '../../core/attachments'
import { addSubject, patchSubject } from '../../core/learn/actions'
import { TeamsError, type TeamsFile } from '../../core/learn/teams'
import { initialState, store } from '../../core/store'
import type { Attachment } from '../../core/types'
import { folderFacts, groupsOf, grow, guessSubject, pickable } from './folder'

const NOW = new Date('2027-01-13T16:20:00').getTime()
const place = { host: 'testschule.sharepoint.com', web: '/sites/chemie', path: '/sites/chemie/Dokumente', name: '2A Chemie' }
const file = (name: string, folder = '', size = 1000): TeamsFile => ({ path: `${place.path}/${folder}/${name}`, name, folder, size, at: '2027-01-08T08:00:00Z' })
const t = (key: string, vars?: Record<string, string | number>) => [key, ...Object.values(vars ?? {})].join(' ')

beforeEach(() => void store.set(initialState(), true))

describe('the files of a folder', () => {
  it('are grouped by subfolder, the one with the newest file first', () => {
    const groups = groupsOf([file('b.pdf', 'Puffer'), file('a.pdf'), file('c.pdf', 'Säuren'), file('d.pdf', 'Puffer')])
    expect(groups.map((g) => [g.folder, g.files.map((f) => f.name)])).toEqual([['', ['a.pdf']], ['Puffer', ['b.pdf', 'd.pdf']], ['Säuren', ['c.pdf']]])
  })

  it('can be picked unless they are too large, and slides always', () => {
    expect([file('a.pdf'), file('b.pdf', '', MAX_BYTES + 1), file('c.pptx', '', MAX_BYTES + 1)].map(pickable)).toEqual([true, false, true])
  })
})

describe('the subject of a folder', () => {
  it('is guessed from the name of the team', () => {
    expect(guessSubject(['AC', 'BCMB'], { ...place, name: '3BHCI_AC' })).toBe('AC')
    expect(guessSubject(['AC', 'BCMB'], { ...place, name: 'Unterlagen', web: '/sites/3BHCI-BCMB-2026' })).toBe('BCMB')
    expect(guessSubject(['AC', 'E'], { ...place, name: 'Machine Learning' })).toBe('')
  })
})

describe('what the row says', () => {
  const s = (patch: object) => ({ shelf: { files: [file('a.pdf'), file('b.pdf')], skipped: 0, cut: false, at: NOW - 5 * 60_000 }, status: undefined, ...patch })

  it('counts, and names what is wrong', () => {
    expect(folderFacts(s({}), NOW, t, 'de')).toBe('teams.checked teams.files 2 vor 5 Minuten')
    expect(folderFacts(s({}), NOW - 5 * 60_000, t, 'de')).toBe('teams.checkedNow teams.files 2')
    expect(folderFacts(s({ status: 'loading' }), NOW, t, 'de')).toBe('teams.looking')
    expect(folderFacts(s({ status: 'login' }), NOW, t, 'de')).toBe('teams.login')
    expect(folderFacts(s({ shelf: undefined }), NOW, t, 'de')).toBe('teams.looking')
  })
})

describe('building in new material', () => {
  const attachment = (name: string): Attachment => ({ id: `f-${name}`, name, type: '', size: 10 })
  const started: string[] = []
  const seen: string[][] = []
  const app = (take: () => Promise<{ files: Attachment[]; missed: string[] }>) =>
    ({
      files: { bytes: async () => null },
      material: { take, seen: (_id: string, files: TeamsFile[]) => seen.push(files.map((f) => f.name)) },
      runner: { startTask: (id: string) => started.push(id) },
    }) as unknown as Ensemble

  beforeEach(() => {
    started.length = 0
    seen.length = 0
  })

  it('starts one task with the files, and only what came counts as seen', async () => {
    const subject = addSubject('AC')
    patchSubject(subject.id, { folder: { ...place, seen: [] } })
    const missed = await grow(app(async () => ({ files: [attachment('a.pdf')], missed: ['b.pdf'] })), subject.id, [file('a.pdf'), file('b.pdf')], 'Stoff einbauen: AC')
    expect(missed).toEqual(['b.pdf'])
    const [task] = Object.values(store.get().tasks)
    expect(task).toMatchObject({ title: 'Stoff einbauen: AC', learn: 'AC', files: [{ name: 'a.pdf' }] })
    expect(task.goal).toContain('neuen Stoff aus Teams: a.pdf.')
    expect(started).toEqual([task.id])
    expect(seen).toEqual([['a.pdf']])
  })

  it('starts nothing when nothing came', async () => {
    const { id } = addSubject('AC')
    expect(await grow(app(async () => ({ files: [], missed: ['b.pdf'] })), id, [file('b.pdf')], '')).toEqual(['b.pdf'])
    await expect(grow(app(vi.fn().mockRejectedValue(new TeamsError('login'))), id, [file('b.pdf')], '')).rejects.toThrow('login')
    expect(store.get().tasks).toEqual({})
    expect([started, seen]).toEqual([[], []])
  })
})
