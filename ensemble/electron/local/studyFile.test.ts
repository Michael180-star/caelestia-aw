import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withStudyFile } from './studyFile'

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ensemble-study-'))
  writeFileSync(join(dir, 'lernset.md'), '# Säuren\nFach: AC\n')
  writeFileSync(join(dir, 'gross.md'), 'x'.repeat(2 * 1024 * 1024 + 1))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('a study set from a file', () => {
  it('is read on this PC, relative to the folder of the run', async () => {
    const wanted = { text: '# Säuren\nFach: AC\n', replace: true }
    expect(await withStudyFile('save_study_set', { file: 'lernset.md', replace: true }, dir)).toEqual(wanted)
    expect(await withStudyFile('save_study_set', { file: join(dir, 'lernset.md'), replace: true }, '/')).toEqual(wanted)
  })

  it('says what is wrong with the file', async () => {
    expect(await withStudyFile('save_study_set', { file: 'weg.md' }, dir)).toBe('Fehler: Die Datei weg.md gibt es nicht.')
    expect(await withStudyFile('save_study_set', { file: '.' }, dir)).toMatch(/^Fehler: /)
    expect(await withStudyFile('save_study_set', { file: 'gross.md' }, dir)).toBe('Fehler: Die Datei gross.md ist größer als 2 MB. Das ist kein Lernset.')
  })

  it('leaves everything else alone', async () => {
    const text = { text: 'a', file: 'lernset.md' }
    expect(await withStudyFile('save_study_set', text, dir)).toBe(text)
    const other = { file: 'lernset.md' }
    expect(await withStudyFile('add_output', other, dir)).toBe(other)
  })
})
