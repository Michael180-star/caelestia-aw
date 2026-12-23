import { existsSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { diskFiles } from './files'

const photo = new Uint8Array([255, 216, 0, 10])
let world = ''
let dir = ''

beforeEach(async () => {
  world = await mkdtemp(join(tmpdir(), 'ensemble-files-'))
  dir = join(world, 'files')
})

afterEach(() => rm(world, { recursive: true, force: true }))

describe('files on this PC', () => {
  it('keep their own name, so Claude can open them from the disk', async () => {
    const files = diskFiles(dir)
    await files.put('f1', 'Foto 1.jpg', photo)
    expect(await files.path('f1', 'Foto 1.jpg')).toBe(join(dir, 'f1', 'Foto 1.jpg'))
    expect(new Uint8Array((await files.get('f1', 'Foto 1.jpg'))!)).toEqual(photo)
    expect(await files.ids()).toEqual(['f1'])
  })

  it('a file that is not here is no error', async () => {
    const files = diskFiles(dir)
    expect(await files.ids()).toEqual([])
    expect(await files.get('f1', 'Foto.jpg')).toBeNull()
    expect(await files.path('f1', 'Foto.jpg')).toBeNull()
  })

  it('go with their folder, the others stay', async () => {
    const files = diskFiles(dir)
    await files.put('f1', 'a.txt', photo)
    await files.put('f2', 'b.txt', photo)
    await files.remove(['f1', 'f3'])
    expect(await files.ids()).toEqual(['f2'])
  })

  it('never lead out of their folder', async () => {
    await mkdir(join(world, 'wichtig'))
    writeFileSync(join(world, 'geheim.txt'), 'geheim')
    const files = diskFiles(dir)
    await files.put('f1', 'a.txt', photo)
    for (const [id, name] of [['..', 'geheim.txt'], ['f1', '../../geheim.txt'], ['f1', '..'], ['f1', '.'], ['f1', ''], ['', 'geheim.txt'], ['f1/..', 'a.txt'], ['f1', 'a\0.txt'], ['f1', 'x\\y']]) {
      await expect(files.put(id, name, photo)).rejects.toThrow()
      expect(await files.get(id, name)).toBeNull()
      expect(await files.path(id, name)).toBeNull()
    }
    await files.remove(['../wichtig', '..', ''])
    expect(existsSync(join(world, 'wichtig'))).toBe(true)
    expect(await files.ids()).toEqual(['f1'])
  })

  it('a copy that was cut off by a crash is not taken for the file', async () => {
    const files = diskFiles(dir)
    await mkdir(join(dir, 'f1'), { recursive: true })
    writeFileSync(join(dir, 'f1', 'a.txt.part'), 'hal')
    expect(await files.get('f1', 'a.txt')).toBeNull()
    await files.put('f1', 'a.txt', photo)
    expect(existsSync(join(dir, 'f1', 'a.txt.part'))).toBe(false)
  })

  it('the folder exists before Claude is pointed at it', async () => {
    expect(existsSync(await diskFiles(dir).folder())).toBe(true)
  })
})
