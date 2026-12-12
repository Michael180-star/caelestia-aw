import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENTS, INVOKE, type DesktopApi, type EventChannel, type InvokeChannel } from './channels'

const invoke = new Set<string>(INVOKE)
const events = new Set<string>(EVENTS)

const api: DesktopApi = {
  platform: process.platform,
  invoke: (channel: InvokeChannel, ...args: unknown[]) =>
    invoke.has(channel) ? ipcRenderer.invoke(channel, ...args) : Promise.reject(new Error(`Unbekannter Kanal ${channel}`)),
  on: (channel: EventChannel, cb: (...args: never[]) => void) => {
    if (!events.has(channel)) return () => undefined
    const listener = (_: IpcRendererEvent, ...args: unknown[]) => (cb as (...a: unknown[]) => void)(...args)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
}

contextBridge.exposeInMainWorld('ensemble', api)
