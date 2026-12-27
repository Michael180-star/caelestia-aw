import { app, BaseWindow, BrowserWindow, session, WebContentsView, type NativeImage, type WebContents } from 'electron'
import { folderOf, listFolder, loadFile, siteName, TeamsError, type Ask, type Listing, type Place, type TeamsProblem } from '../src/core/learn/teams'
import type { TeamsBar, TeamsPick } from '../src/platform/types'
import { barPage, type BarState } from './teamsBar'

type Result<T> = { value: T } | { problem: TeamsProblem }

const START = 'https://teams.microsoft.com/v2/'
const BAR = 60
const SILENT_MS = 25_000
const QUIET_MS = 8_000
const REPLY_MS = 120_000
const ABORTED = -3
const HOME = /(?:^|\.)(?:teams\.microsoft\.com|office\.com|microsoft365\.com|cloud\.microsoft)$/
const SHARE = /\.sharepoint\.(?:com|us|de|cn)$/
const BETWEEN = /\/(?:_forms|_login)\/|\/_layouts\/\d+\/authenticate\.aspx$/i
const HARMLESS = new Set(['storage-access', 'top-level-storage-access', 'clipboard-sanitized-write'])

const safely = { sandbox: true, contextIsolation: true, spellcheck: false } as const
const isHttps = (url: string) => /^https:\/\//i.test(url)
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : '')

let ready = false

function web() {
  const own = session.fromPartition('persist:teams')
  if (!ready) {
    ready = true
    // Teams und Microsoft lassen nur Browser herein, die sie kennen. Electron ist Chrome, sagt es aber anders.
    own.setUserAgent(app.userAgentFallback.replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\d.]+/g, ''))
    own.setPermissionRequestHandler((_contents, permission, allow) => allow(HARMLESS.has(permission)))
    own.setPermissionCheckHandler((_contents, permission) => HARMLESS.has(permission))
  }
  return own
}

const ask: Ask = async (url, accept) => {
  const res = await web().fetch(url, { headers: { Accept: accept }, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(REPLY_MS) })
  return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) }
}

const renewing = new Map<string, Promise<boolean>>()

function renew({ host, web: site }: Place): Promise<boolean> {
  const running = renewing.get(host) ?? silently(`https://${host}${encodeURI(site)}`, host).finally(() => renewing.delete(host))
  renewing.set(host, running)
  return running
}

function silently(url: string, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({ show: false, webPreferences: { ...safely, session: web() } })
    const done = (ok: boolean) => {
      for (const timer of [late, quiet]) clearTimeout(timer)
      resolve(ok)
      if (!win.isDestroyed()) win.destroy()
    }
    const late = setTimeout(() => done(false), SILENT_MS)
    let quiet = late
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('did-navigate', (_e, at, status) => {
      if (hostOf(at) === host && status === 200 && !BETWEEN.test(new URL(at).pathname)) return done(true)
      // Bleibt eine Seite stehen, wartet sie auf Kennwort oder Kontowahl.
      if (quiet !== late) clearTimeout(quiet)
      quiet = setTimeout(() => done(false), QUIET_MS)
    })
    win.webContents.on('did-fail-load', (_e, code, _text, _url, main) => {
      if (main && code !== ABORTED) done(false)
    })
    win.loadURL(url).catch(() => undefined)
  })
}

const refused = (err: unknown) => err instanceof TeamsError && err.reason === 'login'

async function signedIn<T>(place: Place, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (!refused(err)) throw err
  }
  if (!(await renew(place))) throw new TeamsError('login')
  return run().catch((err: unknown) => {
    throw refused(err) ? new TeamsError('blocked') : err
  })
}

const reasonOf = (err: unknown): TeamsProblem => (err instanceof TeamsError ? err.reason : 'offline')
const answer = <T>(run: Promise<T>): Promise<Result<T>> => run.then((value) => ({ value }), (err: unknown) => ({ problem: reasonOf(err) }))

export const listTeams = (place: Place): Promise<Result<Listing>> => answer(signedIn(place, () => listFolder(ask, place)))
export const loadTeams = (place: Place, path: string): Promise<Result<Uint8Array>> => answer(signedIn(place, () => loadFile(ask, place, path)))

export async function signOutTeams(): Promise<void> {
  open?.destroy()
  await web().clearStorageData()
  await web().clearCache()
}

let open: BaseWindow | null = null

const addressesIn = (contents: WebContents) => [contents.getURL(), ...contents.mainFrame.framesInSubtree.map((frame) => frame.url)]

// Ein bekannter Ordner öffnet das Fenster nur zum Anmelden: Sobald er wieder da ist, geht es von selbst zu.
export function pickTeams(from: string | Place | null, bar: TeamsBar, icon: NativeImage): Promise<TeamsPick | null> {
  const known = typeof from === 'string' ? null : from
  const start = known ? `https://${known.host}${encodeURI(known.path)}` : typeof from === 'string' && isHttps(from) ? from : START
  open?.destroy()
  return new Promise((resolve) => {
    const win = new BaseWindow({ width: 1120, height: 820, minWidth: 420, minHeight: 480, title: bar.title, icon, autoHideMenuBar: true, backgroundColor: bar.dark ? '#262624' : '#FAF9F5' })
    const top = new WebContentsView({ webPreferences: { ...safely, partition: 'teams-bar' } })
    const page = new WebContentsView({ webPreferences: { ...safely, session: web() } })
    const site = page.webContents
    let place: Place | null = null
    let busy = false
    let failed = false
    let picked: TeamsPick | null = null
    open = win

    const fit = () => {
      const { width, height } = win.getContentBounds()
      top.setBounds({ x: 0, y: 0, width, height: BAR })
      page.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) })
    }
    const show = (state: Omit<BarState, 'back'>) => {
      if (!top.webContents.isDestroyed()) void top.webContents.executeJavaScript(`show(${JSON.stringify({ ...state, back: site.navigationHistory.canGoBack() })})`).catch(() => undefined)
    }
    const look = () => {
      if (busy || site.isDestroyed()) return
      place = failed ? null : (addressesIn(site).map(folderOf).find(Boolean) ?? null)
      const host = hostOf(site.getURL())
      if (failed) show({ text: bar.problems.offline, action: bar.retry })
      else if (place && known?.host === place.host && known.path === place.path) void go()
      else if (place) show({ text: bar.folder.replace('{name}', place.name), action: bar.take })
      else show({ text: HOME.test(host) ? bar.find : SHARE.test(host) ? bar.open : bar.signIn })
    }
    const go = async () => {
      if (busy) return
      if (!place) return site.reload()
      const chosen = place
      busy = true
      show({ text: bar.checking })
      try {
        const listing = await signedIn(chosen, () => listFolder(ask, chosen))
        const whole = chosen.name === chosen.web.split('/').at(-1)
        picked = { place: whole ? { ...chosen, name: (await siteName(ask, chosen)) ?? chosen.name } : chosen, listing }
        win.close()
      } catch (err) {
        busy = false
        show({ text: bar.problems[reasonOf(err)], action: bar.retry })
      }
    }

    win.contentView.addChildView(page)
    win.contentView.addChildView(top)
    fit()
    win.on('resize', fit)
    win.on('closed', () => {
      if (open === win) open = null
      for (const view of [top, page]) view.webContents.close()
      resolve(picked)
    })

    top.webContents.on('will-navigate', (e) => {
      e.preventDefault()
      if (e.url === 'ensemble:back') site.navigationHistory.goBack()
      if (e.url === 'ensemble:go') void go()
    })

    site.setWindowOpenHandler(({ url }) => {
      if (isHttps(url)) void site.loadURL(url).catch(() => undefined)
      // Teams öffnet manchmal erst ein leeres Fenster und lädt den Ordner danach hinein.
      return url === 'about:blank' ? { action: 'allow', overrideBrowserWindowOptions: { show: false, webPreferences: { ...safely, session: web() } } } : { action: 'deny' }
    })
    site.on('did-create-window', (child) => {
      child.webContents.on('did-start-navigation', (e) => {
        if (!e.isMainFrame || !isHttps(e.url)) return
        void site.loadURL(e.url).catch(() => undefined)
        setImmediate(() => child.isDestroyed() || child.destroy())
      })
    })
    site.on('will-navigate', (e) => {
      if (!isHttps(e.url)) e.preventDefault()
    })
    site.on('did-start-navigation', (e) => {
      if (e.isMainFrame && !e.isSameDocument) failed = false
    })
    site.on('did-navigate', look)
    site.on('did-navigate-in-page', look)
    site.on('did-frame-navigate', look)
    site.on('did-fail-load', (_e, code, _text, _url, main) => {
      if (!main || code === ABORTED) return
      failed = true
      look()
    })

    void top.webContents.loadURL(barPage(bar)).then(look)
    void site.loadURL(start).catch(() => undefined)
    site.focus()
  })
}
