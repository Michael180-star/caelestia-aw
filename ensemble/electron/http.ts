import { net } from 'electron'

export interface ProxyRequest {
  url: string
  method: string
  headers: [string, string][]
  body: Uint8Array<ArrayBuffer> | string | null
}

export interface ProxyResponse {
  status: number
  statusText: string
  headers: [string, string][]
  body: Uint8Array<ArrayBuffer>
}

const ALLOWED = new Set(['api.anthropic.com', 'api.github.com'])
const inflight = new Map<string, AbortController>()

export async function proxyFetch(id: string, req: ProxyRequest): Promise<ProxyResponse> {
  const url = new URL(req.url)
  if (url.protocol !== 'https:' || !ALLOWED.has(url.host)) throw new Error(`Host nicht erlaubt: ${url.host}`)
  const abort = new AbortController()
  inflight.set(id, abort)
  try {
    const res = await net.fetch(url.href, { method: req.method, headers: req.headers, body: req.body ?? undefined, signal: abort.signal, cache: 'no-store' })
    return { status: res.status, statusText: res.statusText, headers: [...res.headers], body: new Uint8Array(await res.arrayBuffer()) }
  } finally {
    inflight.delete(id)
  }
}

export function abortFetch(id: string) {
  inflight.get(id)?.abort()
}
