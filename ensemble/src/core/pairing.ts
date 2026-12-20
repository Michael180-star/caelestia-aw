import { z } from 'zod'
import { fromBase64, fromUtf8, toBase64, utf8 } from './base64'
import { REPO_NAME } from './github/api'

const PREFIX = 'ensemble1.'

const Pairing = z.object({
  repo: z.string().regex(REPO_NAME),
  github: z.string().min(1),
  routines: z.record(z.string().min(1), z.string().min(1)),
})

export type Pairing = z.infer<typeof Pairing>

export function pairingCode(p: Pairing): string {
  return PREFIX + toBase64(utf8(JSON.stringify(p)), true)
}

export function readPairing(text: string): Pairing | null {
  const code = text.replace(/\s+/g, '')
  if (!code.startsWith(PREFIX)) return null
  try {
    const parsed = Pairing.safeParse(JSON.parse(fromUtf8(fromBase64(code.slice(PREFIX.length)))))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
