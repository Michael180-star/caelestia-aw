import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileEnding, pageAnswer } from '../../src/core/page'

interface Fetched {
  raw: Uint8Array
  type: string
  url: string
}

interface PageOptions {
  dir: string
  fetch(url: string, init: RequestInit): Promise<Response>
  max?: number
}

const MAX_BYTES = 20 * 1024 * 1024
const WAIT_MS = 45_000
const KEEP = 20
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; Ensemble)', 'accept-language': 'de,en;q=0.7', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }
const NEEDS_BROWSER = '\n\nDiese Seite entsteht vermutlich erst im Browser. Brauchst du sie, öffne sie dort.'

const known = new Map<string, Fetched>()

async function load(url: string, o: PageOptions): Promise<Fetched> {
  const max = o.max ?? MAX_BYTES
  const res = await o.fetch(url, { headers: HEADERS, credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout(WAIT_MS) }).catch((err: unknown) => {
    const { message, cause } = err as Error & { cause?: Error }
    throw new Error(`Die Seite ist nicht erreichbar: ${cause?.message || message}`)
  })
  if (!res.ok) throw new Error(`Die Seite antwortet mit Fehler ${res.status}.`)
  const parts: Uint8Array[] = []
  let size = 0
  const reader = res.body?.getReader()
  for (let got = await reader?.read(); got && !got.done; got = await reader?.read()) {
    parts.push(got.value)
    size += got.value.length
    if (size <= max) continue
    await reader?.cancel()
    throw new Error('Die Seite ist zu groß.')
  }
  return { raw: Buffer.concat(parts), type: (res.headers.get('content-type') ?? '').toLowerCase(), url: res.url || url }
}

export async function readPage(address: string, part: string, o: PageOptions): Promise<string> {
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error('Das ist keine Webadresse. Sie beginnt mit https://.')
  const page = (part && known.get(url.href)) || (await load(url.href, o))
  known.delete(url.href)
  known.set(url.href, page)
  if (known.size > KEEP) known.delete(known.keys().next().value!)
  const answer = pageAnswer(page.raw, page.type, page.url, part)
  if (answer !== null) return answer.endsWith('(kein Text gefunden)') ? answer + NEEDS_BROWSER : answer
  const path = join(o.dir, `${createHash('sha256').update(url.href).digest('hex').slice(0, 16)}${fileEnding(page.type, page.url)}`)
  await mkdir(o.dir, { recursive: true })
  await writeFile(path, page.raw)
  return `Das ist keine Seite, sondern eine Datei (${page.type}). Öffne sie mit Read: ${path}`
}
