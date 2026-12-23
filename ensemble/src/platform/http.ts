interface RequestParts {
  url: string
  method: string
  headers: [string, string][]
  body: Uint8Array<ArrayBuffer> | null
  signal: AbortSignal
}

export async function requestParts(input: RequestInfo | URL, init?: RequestInit): Promise<RequestParts> {
  const req = new Request(input, init)
  const body = req.body ? new Uint8Array(await req.arrayBuffer()) : null
  return { url: req.url, method: req.method, headers: [...req.headers], body, signal: req.signal }
}

const NO_BODY = new Set([101, 204, 205, 304])

export function toResponse(status: number, headers: [string, string][] | Record<string, string>, body: BodyInit | null, statusText = '') {
  return new Response(NO_BODY.has(status) ? null : body, { status, statusText, headers })
}

export function directBlobs(direct: typeof fetch, native: typeof fetch): typeof fetch {
  return (input, init) => (/^https:\/\/api\.github\.com\/repos\/[^?]+\/git\/blobs\b/.test(String(input)) ? direct(input, init).catch(() => native(input, init)) : native(input, init))
}
