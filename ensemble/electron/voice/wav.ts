export interface Speech {
  sampleRate: number
  pcm: Int16Array
}

export function readWav(buf: Buffer): Speech {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Keine WAV-Datei')
  let sampleRate = 0
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    const body = at + 8
    if (id === 'fmt ') {
      if (buf.readUInt16LE(body) !== 1 || buf.readUInt16LE(body + 2) !== 1 || buf.readUInt16LE(body + 14) !== 16) throw new Error('Nur 16-Bit-Mono-PCM')
      sampleRate = buf.readUInt32LE(body + 4)
    } else if (id === 'data') {
      if (!sampleRate) break
      const bytes = buf.subarray(body, Math.min(buf.length, body + size))
      const pcm = new Int16Array(bytes.length >> 1)
      for (let i = 0; i < pcm.length; i++) pcm[i] = bytes.readInt16LE(i * 2)
      return { sampleRate, pcm }
    }
    at = body + size + (size & 1)
  }
  throw new Error('WAV ohne Daten')
}
