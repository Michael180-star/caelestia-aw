import { CapacitorHttp } from '@capacitor/core'
import { App } from '@capacitor/app'
import { LocalNotifications } from '@capacitor/local-notifications'
import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import type { Platform } from './types'
import { requestParts, toResponse } from './http'

const decoder = new TextDecoder()

function base64ToBytes(data: string) {
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

const nativeFetch: typeof fetch = async (input, init) => {
  const req = await requestParts(input, init)
  const res = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: Object.fromEntries(req.headers),
    data: req.body ? decoder.decode(req.body) : undefined,
    responseType: 'arraybuffer',
  })
  const body = typeof res.data === 'string' ? base64ToBytes(res.data) : new TextEncoder().encode(JSON.stringify(res.data))
  return toResponse(res.status, res.headers, body)
}

const tagIds = new Map<string, number>()
let nextId = 1

export function androidPlatform(): Platform {
  return {
    kind: 'android',
    name: 'Handy',
    fetch: nativeFetch,
    secrets: {
      get: (key) => SecureStorage.getItem(key),
      set: (key, value) => SecureStorage.setItem(key, value),
      remove: (key) => SecureStorage.removeItem(key),
    },
    async notify(n) {
      if ((await LocalNotifications.checkPermissions()).display !== 'granted') {
        if ((await LocalNotifications.requestPermissions()).display !== 'granted') return
      }
      const id = n.tag ? (tagIds.get(n.tag) ?? tagIds.set(n.tag, nextId++).get(n.tag)!) : nextId++
      await LocalNotifications.schedule({ notifications: [{ id, title: n.title, body: n.body }] })
    },
    openExternal: async (url) => void window.open(url, '_blank'),
    onResume(cb) {
      const handle = App.addListener('resume', cb)
      return () => void handle.then((h) => h.remove())
    },
  }
}
