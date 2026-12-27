import { describe, expect, it } from 'vitest'
import type { Job, Message } from '../types'
import { initVoice, voiceReducer, type VoiceEvent, type VoiceState } from './reducer'
import { ReplyTracker, type ReplySource } from './reply'
import { speakable } from './speakable'
import { SentenceSplitter } from './splitter'

describe('speakable', () => {
  it('reads markdown as plain sentences', () => {
    expect(speakable('## Heute\n\n- **Milch** kaufen\n- [Arzt](https://example.com) anrufen\n1. `npm test` laufen lassen')).toBe('Heute. Milch kaufen. Arzt anrufen. npm test laufen lassen')
  })

  it('drops code, images, bare links, tags and emoji', () => {
    const text = 'Hier der Code 🎉:\n```ts\nconst a = 1\n```\n![Bild](x.png) Mehr auf https://example.com/a?b=1 <ruhig/> und <b>fett</b>.'
    expect(speakable(text)).toBe('Hier der Code: Mehr auf und fett.')
  })

  it('drops an unclosed code fence and keeps wiki titles', () => {
    expect(speakable('Siehe [[Steuer 2026]].\n```py\nprint(1)')).toBe('Siehe Steuer 2026.')
  })

  it('turns tables into comma lists and skips rules', () => {
    expect(speakable('| Tag | Zeit |\n|---|:---:|\n| Mo | 9 Uhr |\n\n---\n> Zitat _hier_')).toBe('Tag, Zeit. Mo, 9 Uhr. Zitat hier')
  })

  it('keeps snake_case and arithmetic', () => {
    expect(speakable('Die Datei heißt user_config und 3 * 4 ist 12.')).toBe('Die Datei heißt user_config und 3 * 4 ist 12.')
    expect(speakable('Die Variable _foo_bar bleibt.')).toBe('Die Variable _foo_bar bleibt.')
  })

  it('reads formulas without their commands', () => {
    expect(speakable('Aus $\\ce{H2SO4}$ wird **$\\mathrm{pH} = 2$**.')).toBe('Aus H2SO4 wird pH = 2.')
  })
})

describe('SentenceSplitter', () => {
  it('emits sentences once they are complete', () => {
    const s = new SentenceSplitter()
    expect(s.push('Hallo Alex. Heute ist')).toEqual(['Hallo Alex.'])
    expect(s.push('Hallo Alex. Heute ist viel los! Zuerst')).toEqual(['Heute ist viel los!'])
    expect(s.push('Hallo Alex. Heute ist viel los! Zuerst der Arzt.')).toEqual([])
    expect(s.flush('Hallo Alex. Heute ist viel los! Zuerst der Arzt.')).toEqual(['Zuerst der Arzt.'])
    expect(s.flush('Hallo Alex. Heute ist viel los! Zuerst der Arzt.')).toEqual([])
  })

  it('does not cut after abbreviations, initials or ordinals', () => {
    const s = new SentenceSplitter()
    expect(s.push('Bring z. B. Milch mit, ca. zwei Liter. Am 3. Mai kommt Dr. Huber. Dann')).toEqual(['Bring z. B. Milch mit, ca. zwei Liter.', 'Am 3. Mai kommt Dr. Huber.'])
  })

  it('treats line breaks as boundaries and skips code blocks whole', () => {
    const s = new SentenceSplitter()
    expect(s.push('So geht es:\n```sh\nnpm i. Dann')).toEqual(['So geht es:'])
    expect(s.push('So geht es:\n```sh\nnpm i. Dann\n```\n- erster Punkt\n- zwei')).toEqual(['erster Punkt'])
    expect(s.flush('So geht es:\n```sh\nnpm i. Dann\n```\n- erster Punkt\n- zweiter')).toEqual(['zweiter'])
    expect(new SentenceSplitter().flush('Hm...\n...\n🎉\nAlso gut.')).toEqual(['Hm...', 'Also gut.'])
  })

  it('starts after an offset and survives a shrinking text', () => {
    const s = new SentenceSplitter(13)
    expect(s.push('Alte Antwort. Neue Antwort. Und')).toEqual(['Neue Antwort.'])
    expect(s.push('Alte Antwort.')).toEqual([])
    expect(s.flush('Alte Antwort.\n\nWeiter geht es.')).toEqual(['Weiter geht es.'])
  })

  it('cuts a very long sentence at a comma', () => {
    const long = `Erstens ${'sehr '.repeat(30)}lang, zweitens ${'noch '.repeat(20)}mehr`
    const [first] = new SentenceSplitter().push(long)
    expect(first).toBe(`Erstens ${'sehr '.repeat(30)}lang,`)
  })
})

const run = (events: VoiceEvent[], from: VoiceState = initVoice(true)) => events.reduce(voiceReducer, from)

describe('voiceReducer', () => {
  it('listens, thinks, speaks and listens again when hands-free', () => {
    let s = run([{ type: 'partial', text: 'Wie wird' }])
    expect(s).toMatchObject({ phase: 'listening', heard: 'Wie wird' })
    s = run([{ type: 'heard', text: ' Wie wird das Wetter? ' }], s)
    expect(s).toMatchObject({ phase: 'thinking', heard: 'Wie wird das Wetter?', said: '' })
    s = run([{ type: 'speak', text: 'Sonnig.' }, { type: 'speak', text: 'Bis 20 Grad.' }], s)
    expect(s).toMatchObject({ phase: 'speaking', said: 'Sonnig. Bis 20 Grad.' })
    expect(run([{ type: 'done' }], s)).toMatchObject({ phase: 'listening', heard: '', said: 'Sonnig. Bis 20 Grad.' })
    expect(run([{ type: 'done' }], { ...s, handsFree: false }).phase).toBe('idle')
  })

  it('waits for a tap when nothing was heard', () => {
    const s = run([{ type: 'heard', text: '  ' }])
    expect(s.phase).toBe('idle')
    expect(run([{ type: 'tap' }], s).phase).toBe('listening')
  })

  it('shows the cloud wait only while thinking', () => {
    expect(run([{ type: 'heard', text: 'Plan' }, { type: 'cloud' }]).phase).toBe('cloud')
    expect(run([{ type: 'cloud' }]).phase).toBe('listening')
    expect(run([{ type: 'heard', text: 'Plan' }, { type: 'cloud' }, { type: 'speak', text: 'Fertig.' }]).phase).toBe('speaking')
  })

  it('a tap interrupts the reply and listens', () => {
    const s = run([{ type: 'heard', text: 'Erzähl' }, { type: 'speak', text: 'Es war einmal.' }, { type: 'tap' }])
    expect(s).toMatchObject({ phase: 'listening', heard: '' })
    expect(run([{ type: 'done' }, { type: 'speak', text: 'zu spät' }], s)).toMatchObject({ phase: 'listening', said: 'Es war einmal.' })
  })

  it('mute stops listening and keeps quiet after the reply', () => {
    let s = run([{ type: 'mute' }])
    expect(s).toMatchObject({ phase: 'idle', muted: true })
    expect(run([{ type: 'mute' }], s)).toMatchObject({ phase: 'listening', muted: false })
    s = run([{ type: 'heard', text: 'Hallo' }, { type: 'mute' }, { type: 'speak', text: 'Hi.' }, { type: 'done' }])
    expect(s).toMatchObject({ phase: 'idle', muted: true })
    expect(run([{ type: 'tap' }], s)).toMatchObject({ phase: 'listening', muted: false })
  })

  it('a problem waits for a tap and close is final', () => {
    const s = run([{ type: 'problem', problem: 'denied' }])
    expect(s).toMatchObject({ phase: 'idle', problem: 'denied' })
    expect(run([{ type: 'tap' }], s)).toMatchObject({ phase: 'listening', problem: null })
    expect(run([{ type: 'close' }, { type: 'tap' }]).phase).toBe('closed')
  })
})

const msg = (id: string, text: string, createdAt: number, extra: Partial<Message> = {}): Message => ({ id, threadId: 't', role: 'assistant', text, createdAt, updatedAt: createdAt, jobId: 'j1', ...extra })
const job = (patch: Partial<Job> = {}): Job => ({ id: 'j1', kind: 'chat', threadId: 't', prompt: 'x', state: 'running', waitUntil: null, attempts: 0, origin: 'pc', createdAt: 1, updatedAt: 1, ...patch })

describe('ReplyTracker', () => {
  it('reads only what was added after it started', () => {
    const src: ReplySource = { jobs: { j1: job() }, messages: { a: msg('a', 'Alte Antwort.', 5) }, live: { j1: { jobId: 'j1', text: 'Erster', activity: null } } }
    const r = new ReplyTracker('j1', src)
    expect(r.update(src)).toEqual({ sentences: [], status: 'working' })
    const next = { ...src, live: { j1: { jobId: 'j1', text: 'Erster Satz. Zweiter', activity: null } } }
    expect(r.update(next).sentences).toEqual(['Satz.'])
    const done = { ...next, jobs: { j1: job({ state: 'done' }) }, messages: { a: msg('a', 'Alte Antwort.\n\nErster Satz. Zweiter Satz.', 5) }, live: {} }
    expect(r.update(done)).toEqual({ sentences: ['Zweiter Satz.'], status: 'done' })
  })

  it('follows a reply that moved to the cloud and ignores other jobs', () => {
    const src: ReplySource = { jobs: { j1: job() }, messages: { a: msg('a', 'Ich schaue nach. Moment', 5), other: msg('other', 'Fremd. Auch fremd.', 6, { jobId: 'j2' }) }, live: {} }
    const r = new ReplyTracker('j1', { jobs: {}, messages: {}, live: {} })
    expect(r.update(src).sentences).toEqual(['Ich schaue nach.'])
    const cloud = { ...src, jobs: { j1: job({ engine: 'cloud' }) }, messages: { ...src.messages, c: msg('c', '', 2) } }
    expect(r.update(cloud)).toEqual({ sentences: [], status: 'cloud' })
    const done = { ...cloud, jobs: { j1: job({ engine: 'cloud', state: 'done' }) }, messages: { ...cloud.messages, c: msg('c', 'Es regnet morgen.', 2) } }
    expect(r.update(done)).toEqual({ sentences: ['Moment', 'Es regnet morgen.'], status: 'done' })
    expect(r.update(done).sentences).toEqual([])
  })

  it('reports waiting and failure', () => {
    const r = new ReplyTracker('j1', { jobs: {}, messages: {}, live: {} })
    expect(r.update({ jobs: { j1: job({ state: 'waiting' }) }, messages: {}, live: {} }).status).toBe('waiting')
    expect(r.update({ jobs: { j1: job({ state: 'waiting', waitUntil: 1000 + 30_000 }) }, messages: {}, live: {} }, 1000).status).toBe('working')
    expect(r.update({ jobs: { j1: job({ state: 'waiting', waitUntil: 1000 + 3_600_000 }) }, messages: {}, live: {} }, 1000).status).toBe('waiting')
    expect(r.update({ jobs: { j1: job({ state: 'failed' }) }, messages: { a: msg('a', 'Halb fertig', 5) }, live: {} })).toEqual({ sentences: ['Halb fertig'], status: 'failed' })
    expect(r.update({ jobs: {}, messages: {}, live: {} }).status).toBe('failed')
  })
})
