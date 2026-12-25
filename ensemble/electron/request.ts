import { net, type ClientRequest } from 'electron'
import type { Reply, Transport } from '../src/platform/request'
import type { Api } from './phone'

const WAIT_MS = 20_000
const STALL_MS = 60_000
const MAX_BYTES = 5_000_000

type Watch = (req: ClientRequest, fail: (err: Error) => void) => () => void

const cookies = (headers: Record<string, string | string[]>) => Object.entries(headers).flatMap(([name, value]) => (name.toLowerCase() === 'set-cookie' ? value : []))

function ask(url: string, method: string, headers: Record<string, string>, body: string | Buffer | undefined, watch: Watch): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = net.request({ url, method, redirect: 'manual', credentials: 'omit', cache: 'no-store' })
    const fail = (err: Error) => {
      stop()
      reject(err)
      req.abort()
    }
    const stop = watch(req, fail)
    const done = (reply: Reply) => {
      stop()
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
}

export const send: Transport = ({ url, method, headers, body }) =>
  ask(url, method, headers, body, (_, fail) => {
    const timer = setTimeout(() => fail(new Error('Zeit abgelaufen')), WAIT_MS)
    return () => clearTimeout(timer)
  })

export const upload: Api['upload'] = ({ url, headers, body }, onSent) =>
  ask(url, 'POST', headers, body, (req, fail) => {
    let sent = 0
    let moved = Date.now()
    const timer = setInterval(() => {
      const { current } = req.getUploadProgress()
      if (current > sent) {
        moved = Date.now()
        onSent((sent = current))
      } else if (Date.now() - moved > STALL_MS) fail(new Error('Zeit abgelaufen'))
    }, 250)
    return () => clearInterval(timer)
  })
