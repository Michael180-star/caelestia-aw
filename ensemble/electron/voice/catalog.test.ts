import { describe, expect, it } from 'vitest'
import { earFiles, piperArchive, plan, voiceFor, voiceList } from './catalog'

const want = { language: 'de', voice: '' }
const linux = piperArchive('linux', 'x64')

describe('voice catalog', () => {
  it('picks the default voice for the language and keeps a chosen one that fits', () => {
    expect(voiceFor({ language: 'de', voice: '' }).id).toBe('de_DE-thorsten-medium')
    expect(voiceFor({ language: 'en', voice: '' }).id).toBe('en_US-lessac-medium')
    expect(voiceFor({ language: 'de', voice: 'de_DE-kerstin-low' }).id).toBe('de_DE-kerstin-low')
    expect(voiceFor({ language: 'en', voice: 'de_DE-kerstin-low' }).id).toBe('en_US-lessac-medium')
    expect(voiceFor({ language: 'de', voice: 'gibt-es-nicht' }).id).toBe('de_DE-thorsten-medium')
  })

  it('lists voices with their language', () => {
    const voices = voiceList()
    expect(voices.find((v) => v.id === 'en_GB-alba-medium')).toEqual({ id: 'en_GB-alba-medium', name: 'Alba', lang: 'en-GB' })
    expect(new Set(voices.map((v) => v.id)).size).toBe(voices.length)
  })

  it('pins every download to a revision, a size and a checksum', () => {
    const all = [...earFiles('de'), ...earFiles('en'), ...voiceList().flatMap((v) => voiceFor({ language: v.lang.slice(0, 2), voice: v.id }).files)]
    for (const f of all) {
      expect(f.url).toMatch(/^https:\/\/huggingface\.co\/[\w-]+\/[\w-]+\/resolve\/[0-9a-f]{40}\//)
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.size).toBeGreaterThan(0)
    }
    expect(earFiles('de')[0]).toMatchObject({ path: 'ear/de/encoder.onnx', url: expect.stringMatching(/zipformer-de-int8\/resolve\/\w+\/encoder\.int8\.onnx$/) })
    expect(earFiles('en').map((f) => f.path)).toEqual(['ear/en/encoder.onnx', 'ear/en/decoder.onnx', 'ear/en/joiner.onnx', 'ear/en/tokens.txt'])
    expect(earFiles('fr')).toEqual(earFiles('de'))
    expect(voiceFor({ language: 'de', voice: '' }).files.map((f) => f.path)).toEqual(['voices/de_DE-thorsten-medium.onnx', 'voices/de_DE-thorsten-medium.onnx.json'])
  })

  it('knows the Piper builds it can run', () => {
    expect(linux).toMatchObject({ url: 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz', path: 'downloads/piper_linux_x86_64.tar.gz', bin: 'piper/piper' })
    expect(piperArchive('win32', 'x64')?.bin).toBe('piper/piper.exe')
    expect(piperArchive('darwin', 'arm64')).toBeNull()
  })

  it('plans only what is missing', () => {
    const empty = plan(want, linux, () => false, false)
    const ear = earFiles('de').reduce((n, f) => n + f.size, 0)
    expect(empty.archive).toBe(linux)
    expect(empty.files).toHaveLength(6)
    expect(empty.size).toBe(ear + linux!.size + 63201294 + 4819)
    const voiceOnly = plan({ ...want, voice: 'de_DE-thorsten-high' }, linux, (f) => f.path.startsWith('ear/'), true)
    expect(voiceOnly).toEqual({ files: voiceFor({ language: 'de', voice: 'de_DE-thorsten-high' }).files, archive: null, size: 113895201 + 4875 })
    expect(plan(want, linux, () => true, true)).toEqual({ files: [], archive: null, size: 0 })
    expect(plan(want, null, () => false, false).files.every((f) => f.path.startsWith('ear/'))).toBe(true)
  })
})
