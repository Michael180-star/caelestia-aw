import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Piper } from './piper'

const FAKE = `#!/usr/bin/env node
const { appendFileSync, writeFileSync } = require('node:fs')
const { createInterface } = require('node:readline')
const args = process.argv.slice(2)
const log = process.env.PIPER_LOG
appendFileSync(log, 'start ' + args.join(' ') + '\\n')
if (args.includes('broken')) process.exit(1)
createInterface({ input: process.stdin }).on('line', (line) => {
  const { text, output_file } = JSON.parse(line)
  const samples = Buffer.alloc(text.length * 2)
  for (let i = 0; i < text.length; i++) samples.writeInt16LE(text.charCodeAt(i), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + samples.length, 4); head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(22050, 24)
  head.writeUInt32LE(44100, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(samples.length, 40)
  writeFileSync(output_file, Buffer.concat([head, samples]))
  appendFileSync(log, 'said ' + text + '\\n')
  if (text !== 'stumm') console.log(output_file)
})
`

let dir = ''
let piper: Piper

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ensemble-piper-'))
  await writeFile(join(dir, 'piper.cjs'), FAKE)
  await chmod(join(dir, 'piper.cjs'), 0o755)
  process.env.PIPER_LOG = join(dir, 'log')
  piper = new Piper(join(dir, 'piper.cjs'), dir)
})
afterEach(async () => {
  piper.stop()
  await rm(dir, { recursive: true, force: true })
})

const log = async () => (await readFile(join(dir, 'log'), 'utf8')).trim().split('\n')

describe('Piper', () => {
  it('keeps one process for a voice and speed and returns the audio', async () => {
    const [a, b] = await Promise.all([piper.speak('thorsten.onnx', 1, 'Hallo.'), piper.speak('thorsten.onnx', 1, 'Wie geht es?')])
    expect(a.sampleRate).toBe(22050)
    expect(String.fromCharCode(...a.pcm)).toBe('Hallo.')
    expect(String.fromCharCode(...b.pcm)).toBe('Wie geht es?')
    expect(await log()).toEqual(['start --model thorsten.onnx --json-input --length_scale 1.000', 'said Hallo.', 'said Wie geht es?'])
    expect((await readdir(dir)).filter((f) => f.endsWith('.wav'))).toEqual([])
  })

  it('starts over when the voice or the speed changes', async () => {
    await piper.speak('thorsten.onnx', 1, 'Eins.')
    await piper.speak('thorsten.onnx', 0.8, 'Zwei.')
    await piper.speak('kerstin.onnx', 0.8, 'Drei.')
    const starts = (await log()).filter((l) => l.startsWith('start'))
    expect(starts).toEqual(['start --model thorsten.onnx --json-input --length_scale 1.000', 'start --model thorsten.onnx --json-input --length_scale 0.800', 'start --model kerstin.onnx --json-input --length_scale 0.800'])
  })

  it('fails instead of hanging when Piper quits', async () => {
    await expect(piper.speak('broken', 1, 'Hallo.')).rejects.toThrow('Piper beendet')
    expect(String.fromCharCode(...(await piper.speak('thorsten.onnx', 1, 'Wieder da.')).pcm)).toBe('Wieder da.')
  })

  it('fails the pending sentence when stopped', async () => {
    const pending = piper.speak('thorsten.onnx', 1, 'stumm')
    await new Promise((r) => setTimeout(r, 300))
    piper.stop()
    await expect(pending).rejects.toThrow('Piper beendet')
  })
})
