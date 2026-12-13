export function uid(prefix = ''): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  const time = Date.now().toString(36)
  const rand = Array.from(bytes, (b) => (b % 36).toString(36)).join('')
  return `${prefix}${time}${rand}`
}

export function uuid(): string {
  return crypto.randomUUID()
}

export async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}
