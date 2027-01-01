export function uid(prefix = ''): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  const time = Date.now().toString(36)
  const rand = Array.from(bytes, (b) => (b % 36).toString(36)).join('')
  return `${prefix}${time}${rand}`
}

export function shortId(prefix: string): string {
  return prefix + Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => (n % 36).toString(36)).join('')
}

export async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

function hash31(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return hash
}

export const notificationId = (tag: string): number => Math.abs(hash31(tag)) % 2_000_000_000

export const markOf = (text: string): string => `${text.length.toString(36)}-${(hash31(text) >>> 0).toString(36)}`
