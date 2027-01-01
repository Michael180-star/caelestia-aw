import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readPage } from './page'

let server: Server
let base = ''
const dir = mkdtempSync(join(tmpdir(), 'ensemble-page-'))
const asked: string[] = []
const LONG = Array.from({ length: 2000 }, (_, i) => `Wort${i}`).join(' ')
const PAGES: Record<string, [number, string, string]> = {
  '/seite': [200, 'text/html; charset=utf-8', '<title>Puffer</title><main><p>Ein Puffer hält den pH-Wert.</p></main>'],
  '/lang': [200, 'text/html', `<p>${LONG}</p>`],
  '/blatt.pdf': [200, 'application/pdf', '%PDF-1.7'],
  '/weg': [404, 'text/html', 'weg'],
  '/app': [200, 'text/html', '<title>App</title><div id="root"></div><script src="x.js"></script>'],
}

beforeAll(async () => {
  server = createServer((req, res) => {
    asked.push(`${req.url} ${req.headers.cookie ?? ''}`.trim())
    if (req.url === '/um') return void res.writeHead(302, { location: '/seite' }).end()
    if (req.url === '/riesig') return void res.writeHead(200, { 'content-type': 'text/html' }).end('x'.repeat(3000))
    const [code, type, body] = PAGES[req.url ?? ''] ?? [500, 'text/plain', '']
    res.writeHead(code, { 'content-type': type }).end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const read = (path: string, part = '', max?: number) => readPage(`${base}${path}`, part, { dir, fetch, max })

describe('reading a web page on the PC', () => {
  it('gives its text and the address it ended at', async () => {
    expect(await read('/um')).toBe(`Puffer\n${base}/seite\n\nEin Puffer hält den pH-Wert.`)
  })

  it('goes on in a long page without fetching it again', async () => {
    const first = await read('/lang')
    const next = /Weiter ab Zeichen (\d+)/.exec(first)![1]
    const before = asked.length
    expect(await read('/lang', next)).toMatch(/Wort1999$/)
    expect(asked).toHaveLength(before)
  })

  it('keeps a file for Read', async () => {
    const path = /Read: (.+)$/.exec(await read('/blatt.pdf'))![1]
    expect(path).toMatch(/\.pdf$/)
    expect(readFileSync(path, 'utf8')).toBe('%PDF-1.7')
  })

  it('says when only the browser can show a page', async () => {
    expect(await read('/app')).toMatch(/\(kein Text gefunden\)[^]*Browser/)
  })

  it('explains what went wrong', async () => {
    await expect(read('/weg')).rejects.toThrow('Die Seite antwortet mit Fehler 404.')
    await expect(read('/riesig', '', 1000)).rejects.toThrow('zu groß')
    await expect(readPage('file:///etc/passwd', '', { dir, fetch })).rejects.toThrow('keine Webadresse')
    await expect(readPage('http://127.0.0.1:1/', '', { dir, fetch })).rejects.toThrow('nicht erreichbar')
  })
})
