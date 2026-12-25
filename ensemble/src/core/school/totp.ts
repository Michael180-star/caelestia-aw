const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_MS = 30_000

export function fromBase32(text: string): Uint8Array<ArrayBuffer> | null {
  const digits = [...text.toUpperCase().replace(/[\s=-]/g, '')].map((ch) => BASE32.indexOf(ch))
  if (digits.length < 2 || digits.includes(-1)) return null
  const bits = digits.map((d) => d.toString(2).padStart(5, '0')).join('')
  return Uint8Array.from({ length: Math.floor(bits.length / 8) }, (_, n) => parseInt(bits.slice(n * 8, n * 8 + 8), 2))
}

export async function totp(secret: string, at: number, digits = 6): Promise<string> {
  const counter = new DataView(new ArrayBuffer(8))
  counter.setBigUint64(0, BigInt(Math.floor(at / STEP_MS)))
  const key = await crypto.subtle.importKey('raw', fromBase32(secret) ?? new Uint8Array(1), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, counter))
  const code = (mac.getUint32(mac.getUint8(19) & 15) & 0x7fffffff) % 10 ** digits
  return String(code).padStart(digits, '0')
}
