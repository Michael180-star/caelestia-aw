import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { EVENTS, INVOKE, type DesktopApi, type EventChannel, type InvokeChannel } from './channels'

const invoke = new Set<string>(INVOKE)
const events = new Set<string>(EVENTS)

const api: DesktopApi = {
  platform: process.platform,
  pathFor: (file: File) => webUtils.getPathForFile(file),
  invoke: (channel: InvokeChannel, ...args: unknown[]) =>
    invoke.has(channel)
      ? ipcRenderer.invoke(channel, ...args).catch((e: unknown) => {
          throw new Error(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''))
        })
      : Promise.reject(new Error(`Unbekannter Kanal ${channel}`)),
  on: (channel: EventChannel, cb: (...args: never[]) => void) => {
    if (!events.has(channel)) return () => undefined
    const listener = (_: IpcRendererEvent, ...args: unknown[]) => (cb as (...a: unknown[]) => void)(...args)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
}

contextBridge.exposeInMainWorld('ensemble', api)
