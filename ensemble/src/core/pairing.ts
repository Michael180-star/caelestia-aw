import { z } from 'zod'
import { fromBase64, fromUtf8, toBase64, utf8 } from './base64'
import { REPO_NAME } from './github/api'
import type { Device } from './types'

const PREFIX = 'ensemble1.'

const Link = z.object({ url: z.string().min(1) })
const Login = z.object({ server: z.string().min(1), school: z.string().min(1), name: z.string(), user: z.string().min(1), password: z.string().optional(), key: z.string().optional() })

const Pairing = z.object({
  repo: z.string().regex(REPO_NAME),
  github: z.string().min(1),
  routines: z.record(z.string().min(1), z.string().min(1)),
  untis: z.union([Link, Login]).optional(),
  calendar: Link.optional(),
})

export type Pairing = z.infer<typeof Pairing>

export function pairingCode(p: Pairing): string {
  return PREFIX + toBase64(utf8(JSON.stringify(p)), true)
}

export function readPairing(text: string): Pairing | null {
  const code = text.replace(/\s+/g, '')
  const at = code.lastIndexOf(PREFIX)
  if (at < 0) return null
  try {
    const parsed = Pairing.safeParse(JSON.parse(fromUtf8(fromBase64(code.slice(at + PREFIX.length)))))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function phoneVersion(devices: Record<string, Device>): string | null {
  const phones = Object.values(devices).filter((d) => d.kind === 'android')
  return phones.length ? (phones.sort((a, b) => b.seenAt - a.seenAt)[0].version ?? '') : null
}

export function older(version: string, than: string): boolean {
  const [a, b] = [version, than].map((v) => v.split('.').map(Number))
  const i = b.findIndex((n, k) => n !== (a[k] || 0))
  return i >= 0 && (a[i] || 0) < b[i]
}
