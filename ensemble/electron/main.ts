import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, powerMonitor, shell, Tray } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { RunEvent, ToolCall } from '../src/core/types'
import type { LocalRunRequest } from '../src/platform/types'
import type { EventChannel, InvokeChannel } from './channels'
import { abortFetch, proxyFetch, type ProxyRequest } from './http'
import { findBrowser, installBrowser } from './local/browser'
import { install, status, upgrade } from './local/claude'
import { LocalRuns, probe } from './local/engine'
import { claudeConnectors, claudeMemory, openSafely, outputDir, ownPlugins, pluginsDir, saveFile, setAutostart, trashPlugin } from './pc'
import { secrets } from './secrets'

const DEV_URL = process.env.ENSEMBLE_DEV_URL
const TOOL_TIMEOUT = 5 * 60_000
const QUIT_WAIT_MS = 15_000
const dist = () => join(app.getAppPath(), 'dist')
const icon = () => nativeImage.createFromPath(join(dist(), 'icon.png'))

let win: BrowserWindow | null = null
let tray: Tray | null = null
let keepInTray = true
let quitting = false
let handingOver = false
let quitReady: (() => void) | null = null

function send(channel: EventChannel, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

function show() {
  if (!win) return createWindow(true)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function toggle() {
  if (win?.isVisible() && win.isFocused()) win.hide()
  else show()
}

function openExternal(url: string) {
  if (/^https:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow(visible: boolean) {
  win = new BrowserWindow({
    width: 420,
    height: 820,
    minWidth: 360,
    minHeight: 600,
    show: visible,
    title: 'Ensemble',
    icon: icon(),
    backgroundColor: '#262624',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#262624', symbolColor: '#A6A39B', height: 32 },
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url === win?.webContents.getURL()) return
    e.preventDefault()
    openExternal(url)
  })
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    if (keepInTray) win?.hide()
    else app.quit()
  })
  win.on('closed', () => (win = null))
  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(join(dist(), 'index.html'))
}

function setTray(on: boolean, labels: { open: string; quit: string }) {
  keepInTray = on
  if (!on) {
    tray?.destroy()
    tray = null
    return
  }
  tray ??= new Tray(icon().resize({ width: 22, height: 22 }))
  tray.setToolTip('Ensemble')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: labels.open, click: show },
    { type: 'separator' },
    { label: labels.quit, click: () => app.quit() },
  ]))
  tray.removeAllListeners('click')
  tray.on('click', toggle)
}

const shown = new Map<string, Notification>()

function notify(n: { title: string; body: string; tag?: string }) {
  if (n.tag) shown.get(n.tag)?.close()
  const note = new Notification({ title: n.title, body: n.body, icon: icon() })
  note.on('click', show)
  note.show()
  if (n.tag) shown.set(n.tag, note)
}

const pendingTools = new Map<string, (text: string) => void>()

function callTool(runId: string, call: Omit<ToolCall, 'threadId'>) {
  return new Promise<string>((resolve) => {
    const id = randomUUID()
    const timer = setTimeout(() => answer('Die App hat nicht geantwortet.'), TOOL_TIMEOUT)
    const answer = (text: string) => {
      clearTimeout(timer)
      pendingTools.delete(id)
      resolve(text)
    }
    pendingTools.set(id, answer)
    send('local:tool-call', id, runId, call)
  })
}

const runs = new LocalRuns((runId: string, e: RunEvent) => send('local:event', runId, e), callTool, outputDir)

function handle(channel: InvokeChannel, fn: (...args: never[]) => unknown) {
  ipcMain.handle(channel, (_e, ...args) => (fn as (...a: unknown[]) => unknown)(...args))
}

function registerIpc() {
  handle('secrets:get', (key: string) => secrets.get(key))
  handle('secrets:set', (key: string, value: string) => secrets.set(key, value))
  handle('secrets:remove', (key: string) => secrets.remove(key))
  handle('http:fetch', (id: string, req: ProxyRequest) => proxyFetch(id, req))
  handle('http:abort', (id: string) => abortFetch(id))
  handle('app:notify', notify)
  handle('app:open-external', openExternal)
  handle('app:tray', (on: boolean, labels: { open: string; quit: string }) => setTray(on, labels))
  handle('app:chrome', (color: string, symbolColor: string) => win?.setTitleBarOverlay({ color, symbolColor }))
  handle('app:quit-ready', () => quitReady?.())
  handle('pc:output-dir', outputDir)
  handle('pc:plugins-dir', pluginsDir)
  handle('pc:own-plugins', ownPlugins)
  handle('pc:trash-plugin', trashPlugin)
  handle('pc:browser', findBrowser)
  handle('pc:browser-install', installBrowser)
  handle('pc:pick-folder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handle('pc:open-path', openSafely)
  handle('pc:save-file', async (name: string, data: Uint8Array) => {
    const path = await saveFile(name, data)
    await openSafely(path)
    return path
  })
  handle('pc:claude-memory', claudeMemory)
  handle('pc:claude-connectors', claudeConnectors)
  handle('pc:autostart', setAutostart)
  handle('local:status', status)
  handle('local:install', () => install((s) => send('local:status', s)))
  handle('local:start', (req: LocalRunRequest) => runs.start(req))
  handle('local:steer', (runId: string, text: string) => runs.steer(runId, text))
  handle('local:stop', (runId: string) => runs.stop(runId))
  handle('local:approve', (runId: string, id: string, allow: boolean) => runs.approve(runId, id, allow))
  handle('local:probe', (kind: LocalRunRequest['kind'], secret: string | null) => probe(kind, secret))
  handle('local:tool-result', (id: string, text: string) => pendingTools.get(id)?.(text))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.setAppUserModelId('app.ensemble.agent')
  app.on('second-instance', (_e, argv) => (argv.includes('--toggle') ? toggle() : show()))
  app.on('before-quit', (e) => {
    quitting = true
    if (handingOver || !win || win.isDestroyed()) return
    e.preventDefault()
    handingOver = true
    const timer = setTimeout(() => quitReady?.(), QUIT_WAIT_MS)
    quitReady = () => {
      clearTimeout(timer)
      quitReady = null
      app.quit()
    }
    send('app:quit')
  })
  app.on('window-all-closed', () => {
    if (!keepInTray) app.quit()
  })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    registerIpc()
    createWindow(!process.argv.includes('--hidden'))
    powerMonitor.on('resume', () => send('app:resume'))
    app.on('activate', show)
    void upgrade((s) => send('local:status', s))
  })
}
