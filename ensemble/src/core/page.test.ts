import { describe, expect, it } from 'vitest'
import { pageAnswer, pageLinks, pageText, readable } from './page'

const frame = (main: string) => `<!doctype html><html><head><title>Der  Titel &amp; mehr</title><style>p{color:red}</style></head><body>
<header><a href="/">Start</a></header><nav><ul><li><a href="/a">Menü eins</a></li></ul></nav>
${main}
<aside>Werbung</aside><footer>Impressum</footer><script>if (1 < 2) document.write("<p>böse</p>")</script></body></html>`

describe('readable page', () => {
  it('keeps the article and leaves out everything around it', () => {
    const { title, text } = readable(frame('<main><h1>Puffer</h1><p>Ein Puffer hält den <b>pH-Wert</b> fast gleich.</p></main>'))
    expect(title).toBe('Der Titel & mehr')
    expect(text).toBe('# Puffer\n\nEin Puffer hält den pH-Wert fast gleich.')
  })

  it('takes the whole page when the marked part is nearly empty', () => {
    const body = `<article>Teilen</article><div><p>${'Langer Text. '.repeat(60)}</p></div>`
    expect(readable(frame(body)).text).toContain('Langer Text. Langer Text.')
  })

  it('keeps lists, tables and code readable', () => {
    const { text } = readable(
      '<h2>Liste</h2><ul><li>Eins<ul><li>innen</li></ul></li><li><p>Zwei</p></li></ul><table><tr><th>Stoff</th><th>pKs</th></tr><tr><td>Essigsäure</td><td>4,76</td></tr></table><pre>a = 1\n  b &lt; 2</pre><p>eins<br>zwei</p>',
    )
    expect(text).toBe('## Liste\n\n- Eins\n  - innen\n- Zwei\n\nStoff | pKs\nEssigsäure | 4,76\n\n```\na = 1\n  b < 2\n```\n\neins\nzwei')
  })

  it('understands entities, attributes with brackets and broken markup', () => {
    expect(readable('<p title="a > b">K&ouml;nig &#8364; &#x41; &nbsp;&unbekannt; 3 < 4</p><div>offen <b>fett').text).toBe('König € A &unbekannt; 3 < 4\n\noffen fett')
    expect(readable('<p>vor</p><script>endet nie <p>innen').text).toBe('vor')
    expect(readable('<?xml version="1.0"?><!DOCTYPE html PUBLIC "-//W3C//DTD"><p>Text</p>').text).toBe('Text')
    expect(readable('').text).toBe('')
  })

  it('hands out long pages in pieces and says how to go on', () => {
    const words = Array.from({ length: 4000 }, (_, i) => `Wort${i}`).join(' ')
    const pieces: string[] = []
    for (let at: number | undefined = 0; at !== undefined; ) {
      const out: string = pageText(`<title>Lang</title><p>${words}</p>`, 'https://example.test/x', at)
      expect(out.length).toBeLessThan(12_300)
      expect(out.startsWith(at ? 'https://example.test/x\n\n' : 'Lang\nhttps://example.test/x\n\n')).toBe(true)
      pieces.push(out.split('\n\n')[1])
      const next = /Weiter ab Zeichen (\d+)/.exec(out)
      at = next ? Number(next[1]) : undefined
    }
    expect(pieces).toHaveLength(3)
    expect(pieces.join(' ')).toBe(words)
    expect(pageText('<p>kurz</p>', 'https://example.test', 0)).toBe('https://example.test\n\nkurz')
  })

  it('lists links with full addresses, each once', () => {
    const html = '<a href="/a?x=1&amp;y=2">Erster <b>Link</b></a><a href="/a?x=1&amp;y=2">noch einmal</a><a href="#oben">hoch</a><a href="mailto:x@example.test">Mail</a><a href="https://other.test/"><img src="x"></a>'
    expect(pageLinks(html, 'https://example.test/tief/')).toEqual([{ text: 'Erster Link', url: 'https://example.test/a?x=1&y=2' }])
  })
})

describe('what came back for an address', () => {
  const bytes = (text: string) => new TextEncoder().encode(text)
  const url = 'https://example.test/x'

  it('is a page, its links or plain text', () => {
    expect(pageAnswer(bytes('<title>T</title><p>Hallo</p><a href="/b">Mehr</a>'), 'text/html; charset=utf-8', url, '')).toBe(`T\n${url}\n\nHallo\n\nMehr`)
    expect(pageAnswer(bytes('<a href="/b">Mehr</a>'), 'text/html', url, 'links')).toBe('Mehr: https://example.test/b')
    expect(pageAnswer(bytes('<p>nichts</p>'), '', url, 'links')).toBe('Keine Links gefunden.')
    expect(pageAnswer(bytes('{"a":1}'), 'application/json', url, '')).toBe(`${url}\n\n{"a":1}`)
  })

  it('reads the letters as the page says', () => {
    expect(pageAnswer(Uint8Array.from([0x3c, 0x70, 0x3e, 0xfc]), 'text/html; charset=iso-8859-1', url, '')).toContain('ü')
    expect(pageAnswer(Uint8Array.from([...bytes('<meta charset="windows-1252"><p>'), 0x80]), 'text/html', url, '')).toContain('€')
    expect(pageAnswer(bytes('<p>ü'), 'text/html; charset=gibt-es-nicht', url, '')).toContain('ü')
  })

  it('goes on where the last piece ended', () => {
    expect(pageAnswer(bytes('abcdef'), 'text/plain', url, '3')).toBe(`${url}\n\ndef`)
  })

  it('says nothing when it is a file', () => {
    expect(pageAnswer(bytes('%PDF'), 'application/pdf', url, '')).toBeNull()
  })
})
