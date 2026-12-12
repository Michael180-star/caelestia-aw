export interface Recorded {
  method: string
  path: string
  body: unknown
}

type Handler = (body: unknown, url: URL) => unknown

export class FakeAnthropic {
  calls: Recorded[] = []
  routes = new Map<string, Handler>()

  on(method: string, pattern: string, handler: Handler): this {
    this.routes.set(`${method} ${pattern}`, handler)
    return this
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    this.calls.push({ method, path: url.pathname, body })
    for (const [key, handler] of this.routes) {
      const [m, pattern] = key.split(' ')
      const re = new RegExp(`^${pattern.replace(/:[a-z]+/g, '[^/]+')}$`)
      if (m === method && re.test(url.pathname)) {
        const result = handler(body, url)
        if (result instanceof Response) return result
        return new Response(JSON.stringify(result ?? {}), { status: 200, headers: { 'content-type': 'application/json' } })
      }
    }
    return new Response(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: `${method} ${url.pathname}` } }), { status: 404, headers: { 'content-type': 'application/json' } })
  }

  sent(path: string): unknown[] {
    return this.calls.filter((c) => c.method === 'POST' && c.path === path).flatMap((c) => (c.body as { events: unknown[] }).events)
  }
}
