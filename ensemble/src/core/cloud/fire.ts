export class FireError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAt: number | null = null,
  ) {
    super(message)
  }

  get reason(): 'limit' | 'token' | 'routine' | 'other' {
    if (this.status === 429) return 'limit'
    if (this.status === 401 || this.status === 403) return 'token'
    if (this.status === 404) return 'routine'
    return 'other'
  }
}

export interface Fired {
  sessionId: string | null
  url: string | null
}

export const ROUTINE_ID = /^[A-Za-z0-9_-]{3,100}$/
const LIMIT_FALLBACK_MS = 15 * 60_000

export const fireUrl = (routineId: string) => `https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(routineId)}/fire`
export const ROUTINES_URL = 'https://claude.ai/code/routines'

export function parseRoutineInput(text: string): { id: string | null; token: string | null } {
  const token = text.match(/\bsk-ant-oat\d\d-[A-Za-z0-9_-]+/)?.[0] ?? null
  const bare = text.trim()
  const id = text.match(/\/routines\/([A-Za-z0-9_-]+)\/fire\b/)?.[1] ?? (ROUTINE_ID.test(bare) && !bare.startsWith('sk-ant-') ? bare : null)
  return { id, token }
}

function detail(text: string): string {
  try {
    const data = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
    return (typeof data.error === 'string' ? data.error : data.error?.message) ?? data.message ?? text
  } catch {
    return text
  }
}

export async function fireRoutine(fetch: typeof globalThis.fetch, routineId: string, token: string, text: string, now = Date.now()): Promise<Fired> {
  if (!ROUTINE_ID.test(routineId)) throw new FireError(404, 'invalid routine id')
  const res = await fetch(fireUrl(routineId), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'experimental-cc-routine-2026-04-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ text }),
  })
  if (!res.ok) {
    const after = Number(res.headers.get('retry-after'))
    const retryAt = res.status === 429 ? now + (after > 0 ? after * 1000 : LIMIT_FALLBACK_MS) : null
    throw new FireError(res.status, detail(await res.text().catch(() => '')) || `HTTP ${res.status}`, retryAt)
  }
  const data = (await res.json().catch(() => ({}))) as { claude_code_session_id?: string; claude_code_session_url?: string }
  return { sessionId: data.claude_code_session_id ?? null, url: data.claude_code_session_url ?? null }
}
