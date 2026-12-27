export interface Place {
  host: string
  web: string
  path: string
  name: string
}

export interface TeamsFile {
  path: string
  name: string
  folder: string
  size: number
  at: string
}

export interface Listing {
  files: TeamsFile[]
  skipped: number
  cut: boolean
}

export type TeamsProblem = 'login' | 'blocked' | 'gone' | 'offline'

export interface Answer {
  status: number
  type: string
  bytes: Uint8Array
}

export type Ask = (url: string, accept: string) => Promise<Answer>

export class TeamsError extends Error {
  constructor(readonly reason: TeamsProblem) {
    super(reason)
  }
}

interface Row {
  Name: string
  ServerRelativeUrl: string
  TimeLastModified?: string
  Length?: string | number
}

const HOST = /^[a-z\d-]+\.sharepoint\.(?:com|us|de|cn)$/
const VIEW = /^(\/.+)\/Forms\/[^/]+\.aspx$/i
const LAYOUTS = /^(.*)\/_layouts\/\d+\/[^/]+\.aspx$/i
const SITE = /^\/(?:sites|teams|personal)\/[^/]+/i
const CHANNEL = /^(?:General|Allgemein)$/i
const USEFUL = /\.(?:pdf|pptx?|ppsx|pptm|docx?|docm|xlsx?|xlsm|od[tps]|rtf|txt|md|csv|html?|png|jpe?g|webp|gif)$/i
const JSON_TYPE = 'application/json;odata=nometadata'
const MAX_FOLDERS = 80
const MAX_FILES = 600
const MAX_DEPTH = 6
const AT_ONCE = 4

const parent = (path: string) => path.slice(0, path.lastIndexOf('/'))
const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)
const trimmed = (path: string) => path.replace(/\/+$/, '')

function urlOf(address: string | null): URL | null {
  const url = address && URL.canParse(address) ? new URL(address) : null
  return url?.protocol === 'https:' && HOST.test(url.hostname) ? url : null
}

function pathOf(url: URL): string {
  try {
    return trimmed(decodeURIComponent(url.pathname))
  } catch {
    return trimmed(url.pathname)
  }
}

export function folderOf(address: string): Place | null {
  const url = urlOf(address)
  if (!url) return null
  const page = pathOf(url)
  const elsewhere = urlOf(url.searchParams.get('listurl'))
  const library = elsewhere ? pathOf(elsewhere) : (VIEW.exec(page)?.[1] ?? null)
  const open = trimmed(['parent', 'id', 'RootFolder'].map((key) => url.searchParams.get(key)).find((x) => x?.startsWith('/')) ?? '')
  const mine = page === '/my' || !!LAYOUTS.exec(page)
  if (!library && !(mine && open)) return null
  const path = open || library!
  const web = library ? parent(library) : LAYOUTS.exec(page)?.[1] || SITE.exec(path)?.[0]
  if (!web || !inside(path, library ?? web) || path === web) return null
  const root = parent(path) === web || (parent(parent(path)) === web && CHANNEL.test(last(path)))
  return { host: (elsewhere ?? url).hostname, web, path, name: last(root ? web : path) }
}

const quoted = (path: string) => `'${encodeURIComponent(path.replace(/'/g, "''"))}'`
const base = ({ host, web }: Place) => `https://${host}${encodeURI(web)}/_api/web`

function problemOf(status: number): TeamsProblem | null {
  if (status === 200) return null
  if (status === 401 || status === 403) return 'login'
  return status === 404 ? 'gone' : 'offline'
}

async function send(ask: Ask, url: string, accept: string): Promise<Answer> {
  const answer = await ask(url, accept).catch(() => {
    throw new TeamsError('offline')
  })
  const problem = problemOf(answer.status)
  if (problem) throw new TeamsError(problem)
  return answer
}

async function read<T>(ask: Ask, url: string): Promise<T> {
  const { type, bytes } = await send(ask, url, JSON_TYPE)
  if (!/json/i.test(type)) throw new TeamsError('login')
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}

const rows = async (ask: Ask, place: Place, path: string, what: 'Files' | 'Folders') =>
  (await read<{ value?: Row[] }>(ask, `${base(place)}/GetFolderByServerRelativePath(decodedurl=@p)/${what}?@p=${quoted(path)}&$select=Name,ServerRelativeUrl${what === 'Files' ? ',TimeLastModified,Length' : ''}`)).value ?? []

export async function listFolder(ask: Ask, place: Place): Promise<Listing> {
  const found: Row[] = []
  const hidden = `${place.path}/Forms`
  let level = [place.path]
  let seen = 0
  let cut = false
  for (let depth = 0; level.length; depth++) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += AT_ONCE) {
      if (seen >= MAX_FOLDERS || found.length >= MAX_FILES) {
        cut = true
        break
      }
      const batch = level.slice(i, i + AT_ONCE)
      seen += batch.length
      const results = await Promise.all(batch.map((path) => Promise.all([rows(ask, place, path, 'Files'), rows(ask, place, path, 'Folders')])))
      for (const [files, folders] of results) {
        found.push(...files)
        next.push(...folders.map((f) => f.ServerRelativeUrl).filter((path) => path !== hidden || parent(place.path) !== place.web))
      }
    }
    if (next.length && depth === MAX_DEPTH) cut = true
    level = cut ? [] : next
  }
  const files = found
    .filter((f) => USEFUL.test(f.Name))
    .map((f) => ({ path: f.ServerRelativeUrl, name: f.Name, folder: parent(f.ServerRelativeUrl).slice(place.path.length + 1), size: Number(f.Length) || 0, at: f.TimeLastModified ?? '' }))
    .sort((a, b) => (a.at === b.at ? a.path.localeCompare(b.path, 'de') : a.at < b.at ? 1 : -1))
  return { files, skipped: found.length - files.length, cut }
}

export async function loadFile(ask: Ask, place: Place, path: string): Promise<Uint8Array> {
  const { type, bytes } = await send(ask, `${base(place)}/GetFileByServerRelativePath(decodedurl=@p)/$value?@p=${quoted(path)}`, '*/*')
  if (/html/i.test(type) && !/\.html?$/i.test(path)) throw new TeamsError('login')
  return bytes
}

export async function siteName(ask: Ask, place: Place): Promise<string | null> {
  const title = await read<{ Title?: string }>(ask, `${base(place)}?$select=Title`).catch(() => null)
  return title?.Title?.trim() || null
}
