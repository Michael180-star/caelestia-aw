const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function toBase64(bytes: Uint8Array, url = false): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    const kept = Math.min(4, bytes.length - i + 1)
    const chars = [n >> 18, (n >> 12) & 63, (n >> 6) & 63, n & 63].slice(0, kept).map((c) => ALPHABET[c])
    out += chars.join('') + (url ? '' : '='.repeat(4 - kept))
  }
  return url ? out.replace(/\+/g, '-').replace(/\//g, '_') : out
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let j = 0
  for (let i = 0; i < clean.length; i += 4) {
    let n = 0
    for (let k = 0; k < 4; k++) n = (n << 6) | (i + k < clean.length ? ALPHABET.indexOf(clean[i + k]) : 0)
    const bytes = [n >> 16, (n >> 8) & 255, n & 255]
    for (let k = 0; k < Math.min(3, clean.length - i - 1); k++) out[j++] = bytes[k]
  }
  return out
}

export const utf8 = (text: string) => new TextEncoder().encode(text)
export const fromUtf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
