import { describe, expect, it } from 'vitest'
import { folderOf, listFolder, loadFile, siteName, TeamsError, type Ask, type Place } from './teams'

const HOST = 'https://testschule.sharepoint.com'
const MINE = 'https://testschule-my.sharepoint.com'

describe('the folder behind an address', () => {
  it('knows the view of a library', () => {
    expect(folderOf(`${HOST}/sites/2A-Chemie/Freigegebene%20Dokumente/Forms/AllItems.aspx?id=%2Fsites%2F2A%2DChemie%2FFreigegebene%20Dokumente%2FGeneral%2FS%C3%A4uren&viewid=ab12&p=true`)).toEqual({
      host: 'testschule.sharepoint.com',
      web: '/sites/2A-Chemie',
      path: '/sites/2A-Chemie/Freigegebene Dokumente/General/Säuren',
      name: 'Säuren',
    })
  })

  it('takes the whole library when no folder is open and names it after the site', () => {
    const whole = { host: 'testschule.sharepoint.com', web: '/sites/2A-Chemie', path: '/sites/2A-Chemie/Shared Documents', name: '2A-Chemie' }
    expect(folderOf(`${HOST}/sites/2A-Chemie/Shared%20Documents/Forms/AllItems.aspx`)).toEqual(whole)
    expect(folderOf(`${HOST}/sites/2A-Chemie/Shared%20Documents/Forms/AllItems.aspx?RootFolder=%2Fsites%2F2A%2DChemie%2FShared%20Documents%2FGeneral`)).toEqual({ ...whole, path: `${whole.path}/General` })
    expect(folderOf(`${HOST}/sites/2A-Chemie/Class%20Materials/Forms/AllItems.aspx`)?.path).toBe('/sites/2A-Chemie/Class Materials')
  })

  it('finds the site of a subsite', () => {
    expect(folderOf(`${HOST}/sites/schule/klassen/2a/Dokumente/Forms/AllItems.aspx?id=%2Fsites%2Fschule%2Fklassen%2F2a%2FDokumente%2FPuffer`)).toMatchObject({ web: '/sites/schule/klassen/2a', name: 'Puffer' })
  })

  it('knows a class library opened in OneDrive', () => {
    expect(folderOf(`${MINE}/my?id=%2Fsites%2F2A%2DChemie%2FShared%20Documents%2FGeneral%2FPuffer&listurl=https%3A%2F%2Ftestschule%2Esharepoint%2Ecom%2Fsites%2F2A%2DChemie%2FShared%20Documents`)).toEqual({
      host: 'testschule.sharepoint.com',
      web: '/sites/2A-Chemie',
      path: '/sites/2A-Chemie/Shared Documents/General/Puffer',
      name: 'Puffer',
    })
    expect(folderOf(`${MINE}/personal/alex_example_test/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Falex%5Fexample%5Ftest%2FDocuments%2FMitschrift`)).toEqual({
      host: 'testschule-my.sharepoint.com',
      web: '/personal/alex_example_test',
      path: '/personal/alex_example_test/Documents/Mitschrift',
      name: 'Mitschrift',
    })
    expect(folderOf(`${MINE}/my?id=%2Fpersonal%2Falex%5Fexample%5Ftest%2FDocuments`)).toMatchObject({ web: '/personal/alex_example_test', name: 'alex_example_test' })
  })

  it('takes the folder around an open file', () => {
    expect(folderOf(`${HOST}/sites/x/Dokumente/Forms/AllItems.aspx?id=%2Fsites%2Fx%2FDokumente%2FPuffer%2Fa%2Epdf&parent=%2Fsites%2Fx%2FDokumente%2FPuffer`)?.path).toBe('/sites/x/Dokumente/Puffer')
  })

  it('leaves everything else alone', () => {
    for (const url of [
      'https://teams.microsoft.com/v2/',
      `${HOST}/sites/2A-Chemie`,
      `${HOST}/:f:/s/2A-Chemie/EabcDEF?e=x1`,
      `${HOST}/sites/x/_layouts/15/viewlsts.aspx`,
      'https://login.microsoftonline.com/common/oauth2/authorize?id=%2Fsites%2Fx%2FDokumente',
      'https://sharepoint.com.example.test/sites/x/Dokumente/Forms/AllItems.aspx',
      'http://testschule.sharepoint.com/sites/x/Dokumente/Forms/AllItems.aspx',
      `${HOST}/sites/x/Dokumente/Forms/AllItems.aspx?id=%2Fsites%2Fandere%2FDokumente`,
      'kein Link',
      '',
    ])
      expect(folderOf(url), url).toBeNull()
  })
})

const place: Place = { host: 'testschule.sharepoint.com', web: '/sites/chemie', path: "/sites/chemie/Shared Documents/Alex' Ordner", name: "Alex' Ordner" }
const text = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
const json = (value: unknown[]) => ({ status: 200, type: 'application/json; charset=utf-8', bytes: text({ value }) })

type Entry = { files?: string[]; folders?: string[] }

function library(tree: Record<string, Entry>) {
  const asked: string[] = []
  const ask: Ask = async (address) => {
    const url = new URL(address)
    const [, what] = /GetFolderByServerRelativePath\(decodedurl=@p\)\/(Files|Folders)$/.exec(decodeURIComponent(url.pathname)) ?? []
    const path = (url.searchParams.get('@p') ?? '').replace(/^'|'$/g, '').replace(/''/g, "'")
    asked.push(`${what} ${path}`)
    const entry = tree[path]
    if (!entry) return { status: 404, type: 'application/json', bytes: text({}) }
    if (what === 'Folders') return json((entry.folders ?? []).map((name) => ({ Name: name, ServerRelativeUrl: `${path}/${name}`, ItemCount: 3 })))
    return json((entry.files ?? []).map((name, i) => ({ Name: name, ServerRelativeUrl: `${path}/${name}`, TimeLastModified: `2026-12-0${i + 1}T08:00:00Z`, Length: '2048' })))
  }
  return { ask, asked }
}

describe('the files in a folder', () => {
  it('come with their subfolders, newest first, without videos and notebooks', async () => {
    const path = '/sites/chemie/Shared Documents'
    const { ask } = library({
      [path]: { files: ['Plan.pdf', 'Film.mp4'], folders: ['Puffer', 'Forms', 'Notizbuch'] },
      [`${path}/Puffer`]: { files: ['alt.docx', 'neu.pptx'], folders: ['Übungen'] },
      [`${path}/Puffer/Übungen`]: { files: ['Blatt 1.xlsx'] },
      [`${path}/Forms`]: { files: ['Vorlage.docx'] },
      [`${path}/Notizbuch`]: { files: ['Chemie.one', 'Öffnen.onetoc2'] },
    })
    const { files, skipped, cut } = await listFolder(ask, { ...place, path })
    expect(files.map((f) => `${f.folder}|${f.name}`)).toEqual(['Puffer|neu.pptx', '|Plan.pdf', 'Puffer|alt.docx', 'Puffer/Übungen|Blatt 1.xlsx'])
    expect(files[0]).toEqual({ path: `${path}/Puffer/neu.pptx`, name: 'neu.pptx', folder: 'Puffer', size: 2048, at: '2026-12-02T08:00:00Z' })
    expect([skipped, cut]).toEqual([3, false])
  })

  it('stops at a sensible size and says so', async () => {
    const tree: Record<string, Entry> = { [place.path]: { folders: Array.from({ length: 200 }, (_, i) => `O${i}`) } }
    for (let i = 0; i < 200; i++) tree[`${place.path}/O${i}`] = { files: [`${i}.pdf`] }
    const { ask, asked } = library(tree)
    const { files, cut } = await listFolder(ask, place)
    expect(cut).toBe(true)
    expect(asked.length).toBeLessThan(200)
    expect(files.length).toBeGreaterThan(50)
  })

  it('says what went wrong', async () => {
    const failing = (status: number, type = 'application/json') => listFolder(async () => ({ status, type, bytes: text({}) }), place).catch((e: unknown) => (e instanceof TeamsError ? e.reason : e))
    expect(await failing(401)).toBe('login')
    expect(await failing(403)).toBe('login')
    expect(await failing(200, 'text/html')).toBe('login')
    expect(await failing(404)).toBe('gone')
    expect(await failing(503)).toBe('offline')
    expect(await listFolder(() => Promise.reject(new Error('ERR_INTERNET_DISCONNECTED')), place).catch((e: TeamsError) => e.reason)).toBe('offline')
  })
})

describe('a file and the name of the site', () => {
  it('are fetched from the site they belong to', async () => {
    const asked: string[] = []
    const ask: Ask = async (url) => {
      asked.push(url)
      return url.includes('Title') ? { status: 200, type: 'application/json', bytes: text({ Title: '2A Chemie' }) } : { status: 200, type: 'application/octet-stream', bytes: text('%PDF') }
    }
    expect(new TextDecoder().decode(await loadFile(ask, place, "/sites/chemie/Shared Documents/Alex' Ordner/50 % Säure & mehr.pdf"))).toBe('%PDF')
    expect(asked[0]).toBe("https://testschule.sharepoint.com/sites/chemie/_api/web/GetFileByServerRelativePath(decodedurl=@p)/$value?@p='%2Fsites%2Fchemie%2FShared%20Documents%2FAlex''%20Ordner%2F50%20%25%20S%C3%A4ure%20%26%20mehr.pdf'")
    expect(await siteName(ask, place)).toBe('2A Chemie')
    const page: Ask = async () => ({ status: 200, type: 'text/html; charset=utf-8', bytes: text('<html>Anmelden') })
    expect(await loadFile(page, place, `${place.path}/a.pdf`).catch((e: TeamsError) => e.reason)).toBe('login')
    expect(await loadFile(page, place, `${place.path}/a.html`)).toHaveLength(14)
    expect(await siteName(async () => ({ status: 500, type: 'text/html', bytes: text('') }), place)).toBeNull()
  })
})
