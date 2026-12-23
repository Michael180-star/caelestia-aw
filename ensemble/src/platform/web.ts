import { idbFiles } from './files'
import type { Platform } from './types'
import { browserVoice } from './voice/browser'

const PREFIX = 'ensemble-secret:'

export function webPlatform(): Platform {
  return {
    kind: 'web',
    name: 'Browser',
    fetch: (input, init) => fetch(input, init),
    files: idbFiles(),
    secrets: {
      get: async (key) => localStorage.getItem(PREFIX + key),
      set: async (key, value) => localStorage.setItem(PREFIX + key, value),
      remove: async (key) => localStorage.removeItem(PREFIX + key),
    },
    async notify(n) {
      if (!('Notification' in window)) return
      if (Notification.permission === 'default') await Notification.requestPermission()
      if (Notification.permission === 'granted') new Notification(n.title, { body: n.body, tag: n.tag })
    },
    openExternal: async (url) => void window.open(url, '_blank', 'noopener'),
    async saveFile(name, data) {
      const url = URL.createObjectURL(new Blob([data.slice()]))
      const a = Object.assign(document.createElement('a'), { href: url, download: name })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      return null
    },
    voice: browserVoice(true),
    onResume(cb) {
      const listener = () => {
        if (document.visibilityState === 'visible') cb()
      }
      document.addEventListener('visibilitychange', listener)
      return () => document.removeEventListener('visibilitychange', listener)
    },
  }
}
