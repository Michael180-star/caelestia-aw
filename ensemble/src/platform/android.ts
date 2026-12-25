import { CapacitorCookies, CapacitorHttp, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
import { BackgroundRunner } from '@capacitor/background-runner'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { LocalNotifications } from '@capacitor/local-notifications'
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin'
import type { Platform } from './types'
import { handOver } from '../background/shelf'
import { idbFiles } from './files'
import { directBlobs, fromBridge, requestParts } from './http'
import { askSchool, fromNative, loadCalendar, type Transport } from './request'
import { notificationId } from '../core/ids'
import { androidVoice } from './voice/android'

interface ShellPlugin {
  pin(): Promise<{ asked: boolean }>
  paint(options: { dark: boolean }): Promise<void>
  shelf(options: { change?: Record<string, string | null> }): Promise<Record<string, string>>
}

const Shell = registerPlugin<ShellPlugin>('Shell')
const decoder = new TextDecoder()

function bytesToBase64(bytes: Uint8Array) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

const nativeFetch: typeof fetch = async (input, init) => {
  const req = await requestParts(input, init)
  return fromBridge(await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: Object.fromEntries(req.headers),
    data: req.body ? decoder.decode(req.body) : undefined,
    responseType: 'arraybuffer',
  }))
}

// Android hängt gemerkte Cookies selbst an, zusammen mit dem eigenen Cookie-Kopf stünden sie doppelt in der Anfrage.
const send: Transport = async ({ url, method, headers, body }) => {
  const { origin } = new URL(url)
  await Promise.all(['/', '/WebUntis/'].map((path) => CapacitorCookies.clearCookies({ url: origin + path })))
  return fromNative(await CapacitorHttp.request({ url, method, headers, data: body, responseType: 'text', disableRedirects: true, connectTimeout: 10_000, readTimeout: 20_000 }))
}

let untagged = 1

async function mayNotify(): Promise<boolean> {
  if ((await LocalNotifications.checkPermissions()).display === 'granted') return true
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

export function androidPlatform(): Platform {
  // Capacitor lässt jedes aufgenommene Foto hier liegen, die App hat dann längst ihre Kopie.
  void Filesystem.rmdir({ path: 'Pictures', directory: Directory.External, recursive: true }).catch(() => undefined)
  return {
    kind: 'android',
    name: 'Handy',
    fetch: directBlobs((input, init) => fetch(input, init), nativeFetch),
    files: idbFiles(),
    secrets: {
      get: (key) => SecureStoragePlugin.get({ key }).then((r) => r.value, () => null),
      set: async (key, value) => void (await SecureStoragePlugin.set({ key, value })),
      remove: async (key) => void (await SecureStoragePlugin.remove({ key }).catch(() => null)),
    },
    async notify(n) {
      if (!(await mayNotify())) return
      await LocalNotifications.schedule({ notifications: [{ id: n.tag ? notificationId(n.tag) : untagged++, title: n.title, body: n.body, extra: { tag: n.tag } }] })
    },
    openExternal: async (url) => void window.open(url, '_blank'),
    untis: (req) => askSchool(send, req),
    calendar: (url) => loadCalendar(send, url),
    async scan(instructions) {
      const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner')
      const result = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE, scanInstructions: instructions }).catch(() => null)
      return result?.ScanResult || null
    },
    async saveFile(name, data) {
      const path = `Ensemble/${name.replace(/[\\/]/g, '_')}`
      await Filesystem.writeFile({ path, data: bytesToBase64(data), directory: Directory.Documents, recursive: true })
      return path
    },
    onResume(cb) {
      const handle = App.addListener('resume', cb)
      return () => void handle.then((h) => h.remove())
    },
    onBack(back) {
      const handle = App.addListener('backButton', () => back() || void App.minimizeApp())
      return () => void handle.then((h) => h.remove())
    },
    onNote(open) {
      const handles = [
        BackgroundRunner.addListener('backgroundRunnerNotificationReceived', (e) => open(e.actionTypeId)),
        LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => void (notification.extra?.tag && open(notification.extra.tag))),
      ]
      return () => handles.forEach((handle) => void handle.then((h) => h.remove()))
    },
    pinHome: async () => (await Shell.pin()).asked,
    async paint(dark) {
      await Shell.paint({ dark })
      await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
    },
    voice: androidVoice(),
    async background(config) {
      if (config) await mayNotify()
      return handOver((change) => Shell.shelf({ change }), config)
    },
  }
}
