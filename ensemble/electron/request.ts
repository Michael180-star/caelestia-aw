import { net } from 'electron'
import type { Transport } from '../src/platform/request'

const WAIT_MS = 20_000
const MAX_BYTES = 5_000_000

const cookies = (headers: Record<string, string | string[]>) => Object.entries(headers).flatMap(([name, value]) => (name.toLowerCase() === 'set-cookie' ? value : []))

export const send: Transport = ({ url, method, headers, body }) =>
  new Promise((resolve, reject) => {
    const req = net.request({ url, method, redirect: 'manual', credentials: 'omit', cache: 'no-store' })
    const fail = (err: Error) => {
      clearTimeout(timer)
      reject(err)
      req.abort()
    }
    const timer = setTimeout(() => fail(new Error('Zeit abgelaufen')), WAIT_MS)
    const done: typeof resolve = (reply) => {
      clearTimeout(timer)
      resolve(reply)
    }
    for (const [name, value] of Object.entries(headers)) req.setHeader(name, value)
    req.on('error', fail)
    req.on('redirect', (status, _method, location, got) => done({ status, cookies: cookies(got), text: '', location }))
    req.on('response', (res) => {
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (part) => {
        size += part.length
        if (size > MAX_BYTES) fail(new Error('Antwort zu groß'))
        else parts.push(part)
      })
      res.on('error', () => fail(new Error('Verbindung abgebrochen')))
      res.on('aborted', () => fail(new Error('Verbindung abgebrochen')))
      res.on('end', () => done({ status: res.statusCode, cookies: cookies(res.headers), text: Buffer.concat(parts).toString('utf8'), location: null }))
    })
    req.end(body)
  })
