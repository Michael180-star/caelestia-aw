import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListenOptions } from '../types'

const phone = vi.hoisted(() => ({ calls: [] as string[], has: { available: true, own: true }, pause: () => {}, read: (_last: boolean): unknown => null, heard: 'Vom System' }))

vi.mock('@capacitor/core', () => ({
  registerPlugin: () => ({
    available: async () => phone.has,
    checkPermissions: async () => ({ microphone: 'granted' }),
    requestPermissions: async () => ({ microphone: 'granted' }),
    listen: async (_o: unknown, heard: (now: unknown) => void) => {
      phone.calls.push('listen')
      setTimeout(() => heard({ text: phone.heard, over: true }))
    },
    stop: async () => void phone.calls.push('stop'),
    open: async () => void phone.calls.push('open'),
    read: async ({ from, last }: { from: number; last: boolean }) => {
      phone.calls.push(`read ${from}${last ? ' last' : ''}`)
      return phone.read(last)
    },
    halt: async () => void phone.calls.push('halt'),
    close: async () => void phone.calls.push('close'),
  }),
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: (_name: string, cb: () => void) => void (phone.pause = cb) } }))
vi.mock('@capacitor-community/text-to-speech', () => ({ TextToSpeech: { getSupportedVoices: async () => ({ voices: [] }), stop: async () => undefined } }))

const { androidVoice } = await import('./android')

const talk = { pieces: [{ at: 200, text: ' Hallo' }, { at: 400, text: ' Gym' }], until: 900, loud: [0.1] }

function listen(voice: ReturnType<typeof androidVoice>, over: Partial<ListenOptions> = {}) {
  const phases: string[] = []
  const texts: string[] = []
  const said = voice.listen({ language: 'de', continuous: true, onPartial: (t) => texts.push(t), onPhase: (mic, writing) => phases.push(`${mic ? 'mic' : '–'}${writing ? ' schreibt' : ''}`), ...over })
  said.catch(() => undefined)
  return { said, phases, texts }
}

beforeEach(() => {
  phone.calls = []
  phone.has = { available: true, own: true }
  phone.read = () => talk
})

describe('listening on the phone', () => {
  it('writes German with the model in the app, live and until stopped', async () => {
    const voice = androidVoice()
    const { said, phases, texts } = listen(voice)
    await vi.waitFor(() => expect(texts).toEqual(['Hallo Gym']))
    voice.stopListening()
    expect(await said).toBe('Hallo Gym')
    expect(phone.calls).toEqual(['open', 'read 0', 'halt', 'read 0 last', 'close'])
    expect(phases).toEqual(['mic', '– schreibt'])
  })

  it('leaves other languages to Android, and German too when asked', async () => {
    for (const over of [{ language: 'en' }, { system: true }]) {
      phone.calls = []
      expect(await listen(androidVoice(), { continuous: false, ...over }).said).toBe('Vom System')
      expect(phone.calls).toEqual(['listen'])
    }
  })

  it('goes on with Android when the model does not run on this phone, and stays there', async () => {
    phone.read = () => Promise.reject(new Error('java.lang.OutOfMemoryError'))
    const voice = androidVoice()
    expect(await listen(voice, { continuous: false }).said).toBe('Vom System')
    expect(phone.calls).toEqual(['open', 'read 0', 'close', 'listen'])
    expect(await voice.status({ language: 'de', voice: '' })).toMatchObject({ listen: true, system: false })
    phone.calls = []
    expect(await listen(voice, { continuous: false }).said).toBe('Vom System')
    expect(phone.calls).toEqual(['listen'])
  })

  it('says so when the model does not run and Android has nothing either', async () => {
    phone.has = { available: false, own: true }
    phone.read = () => Promise.reject(new Error('java.lang.OutOfMemoryError'))
    await expect(listen(androidVoice()).said).rejects.toThrow('OutOfMemoryError')
    phone.has = { available: false, own: false }
    await expect(listen(androidVoice()).said).rejects.toThrow('unavailable')
  })

  it('stops when the app is left', async () => {
    const { said, texts } = listen(androidVoice())
    await vi.waitFor(() => expect(texts).toHaveLength(1))
    phone.pause()
    expect(await said).toBe('Hallo Gym')
  })

  it('knows what this phone can do', async () => {
    const status = (language: string) => androidVoice().status({ language, voice: '' })
    expect(await status('de')).toMatchObject({ listen: true, system: true })
    expect(await status('en')).toMatchObject({ listen: true, system: false })
    phone.has = { available: false, own: true }
    expect(await status('de')).toMatchObject({ listen: true, system: false })
    expect(await status('en')).toMatchObject({ listen: false, system: false })
  })
})
