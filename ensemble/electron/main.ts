import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, session, shell, Tray, utilityProcess } from 'electron'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFile, readFile, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { RunEvent, ToolCall } from '../src/core/types'
import { askSchool, loadCalendar } from '../src/platform/request'
import type { LocalRunRequest, LoginRef, RawRequest, SetupRequest, TeamsBar, VoiceWant } from '../src/platform/types'
import type { Place } from '../src/core/learn/teams'
import type { EventChannel, InvokeChannel } from './channels'
import { CodexHost } from './codex/host'
import { CodexPackage, codexTarget } from './codex/package'
import { diskFiles } from './files'
import { abortFetch, proxyFetch, type ProxyRequest } from './http'
import { passwordStore } from './keyring'
import { findBrowser, installBrowser } from './local/browser'
import { binary, claudeEnv, claudeHome, install, status, upgrade } from './local/claude'
import { LocalRuns, probe } from './local/engine'
import { Logins } from './local/logins'
import { claudeConnectors, claudeMemory, openSafely, outputDir, ownPlugins, pluginsDir, saveFile, setAutostart, trashPlugin } from './pc'
import { PhoneShare } from './phone'
import { send as request, upload } from './request'
import { secrets } from './secrets'
import { listTeams, loadTeams, pickTeams, signOutTeams } from './teams'
import { VoiceHost, type SpeakRequest } from './voice/host'

const DEV_URL = process.env.ENSEMBLE_DEV_URL
const TOOL_TIMEOUT = 5 * 60_000
const QUIT_WAIT_MS = 15_000
const SETUP_MAX_BYTES = 100_000
const dist = () => join(app.getAppPath(), 'dist')
const icon = () => nativeImage.createFromPath(join(dist(), 'icon.png'))

let win: BrowserWindow | null = null
let tray: Tray | null = null
let keepInTray = true
let quitting = false
let handingOver = false
let quitReady: (() => void) | null = null
let setup: SetupRequest | null = null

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

function setupArg(argv: string[]): string | null {
  const i = argv.findIndex((a) => a === '--setup' || a.startsWith('--setup='))
  if (i < 0) return null
  return argv[i] === '--setup' ? (argv[i + 1] ?? null) : argv[i].slice('--setup='.length)
}

async function readSetup(path: string) {
  const text = await stat(path).then((f) => (f.isFile() && f.size <= SETUP_MAX_BYTES ? readFile(path, 'utf8') : null)).catch(() => null)
  setup = { path, text }
  send('app:setup')
}

async function setupDone(path: string, ok: boolean) {
  if (setup?.path !== path) return
  setup = null
  if (ok) await rm(path, { force: true })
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
      autoplayPolicy: 'no-user-gesture-required',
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
  note.on('click', () => {
    show()
    if (n.tag) send('app:note', n.tag)
  })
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

const codexDir = join(app.getPath('userData'), 'codex')
const codexPkg = new CodexPackage(codexDir, codexTarget(process.platform, process.arch), (url) => net.fetch(url), (s) => send('codex:status', s))
const codex = new CodexHost({
  dir: codexDir,
  version: app.getVersion(),
  pkg: codexPkg,
  spawn: (exe, args, env) => spawn(exe, args, { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }),
  open: async (url) => openExternal(url),
})

const installClaude = () => install((s) => send('local:status', s))

const logins = new Logins({
  dir: join(app.getPath('userData'), 'logins'),
  home: claudeHome,
  env: claudeEnv,
  binary,
  install: async () => (await installClaude()).error,
  spawn: (exe, args, env) => spawn(exe, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }),
  progress: (p) => send('local:login-progress', p),
})

const files = diskFiles(join(app.getPath('userData'), 'files'))

const runs = new LocalRuns((runId: string, e: RunEvent) => send('local:event', runId, e), callTool, outputDir, files.folder, logins, codex)

const phoneApp = () => (app.isPackaged ? join(process.resourcesPath, 'phone', 'Ensemble.apk') : join(app.getAppPath(), 'android/app/build/outputs/apk/release/app-release.apk'))

const voice = new VoiceHost({
  dir: join(app.getPath('userData'), 'voice'),
  tmp: app.getPath('temp'),
  platform: process.platform,
  arch: process.arch,
  phoneApp: phoneApp(),
  fetch: (url) => net.fetch(url),
  fork: () => utilityProcess.fork(join(import.meta.dirname, 'voice-worker.mjs'), [], { serviceName: 'Ensemble Sprache' }),
  emit: (s) => send('voice:status', s),
})

function handle(channel: InvokeChannel, fn: (...args: never[]) => unknown) {
  ipcMain.handle(channel, (_e, ...args) => (fn as (...a: unknown[]) => unknown)(...args))
}

const phoneFile = `Ensemble-${app.getVersion()}.apk`
const phone = new PhoneShare(phoneFile, () => readFile(phoneApp()).catch(() => null), { send: request, upload })

async function savePhoneApp() {
  const path = join(app.getPath('downloads'), phoneFile)
  await copyFile(phoneApp(), path)
  shell.showItemInFolder(path)
  return path
}

function registerIpc() {
  handle('secrets:get', (key: string) => secrets.get(key))
  handle('secrets:set', (key: string, value: string) => secrets.set(key, value))
  handle('secrets:remove', (key: string) => secrets.remove(key))
  handle('http:fetch', (id: string, req: ProxyRequest) => proxyFetch(id, req))
  handle('http:abort', (id: string) => abortFetch(id))
  handle('net:untis', (req: RawRequest) => askSchool(request, req))
  handle('net:calendar', (url: string) => loadCalendar(request, url))
  handle('app:notify', notify)
  handle('app:open-external', openExternal)
  handle('app:tray', (on: boolean, labels: { open: string; quit: string }) => setTray(on, labels))
  handle('app:chrome', (color: string, symbolColor: string) => win?.setTitleBarOverlay({ color, symbolColor }))
  handle('app:quit-ready', () => quitReady?.())
  handle('setup:take', () => setup)
  handle('setup:done', setupDone)
  handle('files:put', files.put)
  handle('files:get', files.get)
  handle('files:path', files.path)
  handle('files:ids', files.ids)
  handle('files:remove', files.remove)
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
  handle('phone:app', () => stat(phoneApp()).then(({ size }) => ({ version: app.getVersion(), size })).catch(() => null))
  handle('phone:link', (repo: string, token: string) => phone.link(repo, token, (share) => send('phone:progress', share)))
  handle('phone:save-app', savePhoneApp)
  handle('teams:pick', (from: Place | null, bar: TeamsBar) => pickTeams(from, bar, icon()))
  handle('teams:list', (place: Place) => listTeams(place))
  handle('teams:load', (place: Place, path: string) => loadTeams(place, path))
  handle('teams:sign-out', signOutTeams)
  handle('local:status', status)
  handle('local:install', installClaude)
  handle('local:start', (req: LocalRunRequest) => runs.start(req))
  handle('local:steer', (runId: string, text: string) => runs.steer(runId, text))
  handle('local:stop', (runId: string) => runs.stop(runId))
  handle('local:approve', (runId: string, id: string, allow: boolean) => runs.approve(runId, id, allow))
  handle('local:probe', (kind: LocalRunRequest['kind'], secret: string | null, login: LoginRef | null) => probe(logins, { kind, secret, login }))
  handle('local:logins', (check: boolean) => logins.list(check))
  handle('local:login', (email: string | null) => logins.login(email))
  handle('local:login-code', (code: string) => logins.code(code))
  handle('local:cancel-login', () => logins.cancel())
  handle('local:logout', (login: LoginRef) => logins.logout(login))
  handle('local:tool-result', (id: string, text: string) => pendingTools.get(id)?.(text))
  handle('voice:status', (want: VoiceWant) => voice.status(want))
  handle('voice:prepare', (want: VoiceWant) => voice.prepare(want))
  handle('voice:hear', (audio: Float32Array, language: string) => voice.hear(audio, language))
  handle('voice:speak', (text: string, req: SpeakRequest) => voice.speak(text, req))
  handle('codex:status', () => codexPkg.status())
  handle('codex:install', () => codexPkg.install())
  handle('codex:login', (account: string) => codex.login(account))
  handle('codex:cancel-login', (account: string) => codex.cancelLogin(account))
  handle('codex:logout', (account: string) => codex.logout(account))
  handle('codex:account', (account: string) => codex.account(account))
  handle('codex:limits', (account: string) => codex.limits(account))
  handle('codex:forget', (account: string) => codex.forget(account))
  handle('codex:signed-in', () => codex.signedIn())
}

const startSetup = setupArg(process.argv)
const setupFile = startSetup ? resolve(startSetup) : null

if (process.platform === 'linux') app.commandLine.appendSwitch('enable-speech-dispatcher')
const keyring = passwordStore(process.platform, process.argv, process.env)
if (keyring) app.commandLine.appendSwitch('password-store', keyring)

if (!app.requestSingleInstanceLock({ setupFile })) app.quit()
else {
  app.setAppUserModelId('app.ensemble.agent')
  app.on('second-instance', (_e, argv, _cwd, data) => {
    const file = (data as { setupFile?: string | null } | null)?.setupFile
    if (argv.includes('--toggle') && !file) return toggle()
    show()
    if (file) void readSetup(file)
  })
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
  app.on('will-quit', () => {
    logins.cancel()
    voice.dispose()
    void codex.dispose()
  })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    session.defaultSession.setSpellCheckerLanguages([])
    registerIpc()
    createWindow(!!setupFile || !process.argv.includes('--hidden'))
    if (setupFile) void readSetup(setupFile)
    powerMonitor.on('resume', () => send('app:resume'))
    app.on('activate', show)
    void upgrade((s) => send('local:status', s))
    void logins.clean().catch(() => undefined)
  })
}
