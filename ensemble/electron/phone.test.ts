import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Reply } from '../src/platform/request'
import { PhoneShare, endOf, type Api } from './phone'

const REPO = 'alex/ensemble-daten'
const NAME = 'Ensemble-0.6.0.apk'
const APK = Buffer.from('PK\u0003\u0004 die App')
const NOW = Date.parse('2027-01-13T16:20:00Z')
const digest = (data: Buffer) => `sha256:${createHash('sha256').update(data).digest('hex')}`
const base64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

interface Asset {
  id: number
  name: string
  size: number
  state: string
  digest: string | null
  data: Buffer
}

class FakeReleases implements Api {
  releases: { id: number; tag_name: string; draft: boolean; assets: Asset[] }[] = []
  log: string[] = []
  leaks: string[] = []
  draftLinks = true
  openLinks = true
  writable = true
  offline = false
  padding = ''
  private id = 1

  private reply = (status: number, body: unknown = '', location: string | null = null): Reply => ({ status, cookies: [], text: typeof body === 'string' ? body : JSON.stringify(body), location })

  add(tag: string, assets: Partial<Asset>[] = [], draft = true) {
    const release = { id: this.id++, tag_name: tag, draft, assets: assets.map((a) => ({ id: this.id++, name: NAME, size: APK.length, state: 'uploaded', digest: digest(APK), data: APK, ...a })) }
    this.releases.push(release)
    return release
  }

  async send({ url, method, headers, body }: Parameters<Api['send']>[0]): Promise<Reply> {
    if (this.offline) throw new Error('net::ERR_INTERNET_DISCONNECTED')
    const u = new URL(url)
    if (u.host === 'signed.example') {
      if (headers.Authorization) this.leaks.push(url)
      const asset = this.releases.flatMap((r) => r.assets).find((a) => u.pathname === `/${a.id}`)
      return this.openLinks && asset ? this.reply(206, asset.data.subarray(0, 4).toString()) : this.reply(403, 'nur mit Anmeldung')
    }
    this.log.push(`${method} ${u.pathname.replace(`/repos/${REPO}`, '')}`)
    if (headers.Authorization !== 'Bearer test-token') return this.reply(401, { message: 'Bad credentials' })
    if (method !== 'GET' && !this.writable) return this.reply(403, { message: 'Resource not accessible' })
    const path = u.pathname.replace(`/repos/${REPO}/releases`, '')
    if (!path && method === 'GET') return this.reply(200, this.releases.map((r) => ({ ...r, assets: r.assets.map(({ data: _, ...a }) => a) })))
    if (!path) {
      const { tag_name, draft } = JSON.parse(body!) as { tag_name: string; draft: boolean }
      return this.reply(201, this.add(tag_name, [], draft))
    }
    const release = this.releases.find((r) => path === `/${r.id}` || r.assets.some((a) => path === `/assets/${a.id}`))
    if (!release) return this.reply(404, { message: 'Not Found' })
    if (method === 'PATCH') return this.reply(200, Object.assign(release, JSON.parse(body!)))
    const id = Number(path.split('/').at(-1))
    if (method === 'DELETE') {
      release.assets = release.assets.filter((a) => a.id !== id)
      return this.reply(204)
    }
    if (release.draft && !this.draftLinks) return this.reply(404, { message: 'Not Found' })
    return this.reply(302, '', `https://signed.example/${id}?se=${encodeURIComponent('2027-01-13T17:20:00Z')}&jwt=h.${base64({ nbf: NOW / 1000, exp: NOW / 1000 + 200 })}.s${this.padding}`)
  }

  async upload({ url, headers, body }: Parameters<Api['upload']>[0], onSent: (bytes: number) => void): Promise<Reply> {
    const u = new URL(url)
    this.log.push(`UPLOAD ${u.searchParams.get('name')} ${headers['Content-Type']}`)
    const release = this.releases.find((r) => u.host === 'uploads.github.com' && u.pathname === `/repos/${REPO}/releases/${r.id}/assets`)
    if (!release || release.assets.some((a) => a.name === u.searchParams.get('name'))) return this.reply(422, { message: 'already_exists' })
    onSent(body.length / 2)
    onSent(body.length)
    const asset = { id: this.id++, name: u.searchParams.get('name')!, size: body.length, state: 'uploaded', digest: digest(body), data: body }
    release.assets.push(asset)
    return this.reply(201, { ...asset, data: undefined })
  }
}

let github: FakeReleases
let share: PhoneShare
let progress: number[]

const link = (repo = REPO, token = 'test-token') => share.link(repo, token, (part) => progress.push(part), NOW)
const uploads = () => github.log.filter((line) => line.startsWith('UPLOAD')).length

beforeEach(() => {
  github = new FakeReleases()
  share = new PhoneShare(NAME, async () => APK, github)
  progress = []
})

describe('the phone app as a link', () => {
  it('puts the app into a draft in the private repo and hands out a link that needs no login', async () => {
    const got = await link()
    expect(got).toMatchObject({ url: expect.stringMatching(/^https:\/\/signed\.example\//), until: NOW + 200_000 })
    expect(github.releases).toMatchObject([{ tag_name: 'ensemble-app', draft: true, assets: [{ name: NAME, data: APK }] }])
    expect(github.log).toContain(`UPLOAD ${NAME} application/vnd.android.package-archive`)
    expect(progress).toEqual([0, 0.5, 1])
    expect(github.leaks).toEqual([])
  })

  it('uploads once, later links use the file that lies there', async () => {
    await link()
    progress = []
    expect(await link()).toMatchObject({ url: expect.any(String) })
    expect(uploads()).toBe(1)
    expect(progress).toEqual([])
  })

  it('asks GitHub once when the page wants the link twice at the same time', async () => {
    const [a, b] = await Promise.all([link(), link()])
    expect(a).toEqual(b)
    expect(uploads()).toBe(1)
  })

  it('replaces older versions, a broken upload and a file with other content', async () => {
    const { assets } = github.add('ensemble-app', [{ name: 'Ensemble-0.5.0.apk' }, { state: 'starter' }])
    await link()
    expect(github.releases[0].assets).toMatchObject([{ name: NAME, state: 'uploaded' }])
    expect(github.log.indexOf(`DELETE /releases/assets/${assets[1].id}`)).toBeLessThan(github.log.findIndex((line) => line.startsWith('UPLOAD')))
    expect(github.log.indexOf(`DELETE /releases/assets/${assets[0].id}`)).toBeGreaterThan(github.log.findIndex((line) => line.startsWith('UPLOAD')))
    github.releases[0].assets[0].digest = digest(Buffer.from('anders'))
    await link()
    expect(uploads()).toBe(2)
  })

  it('leaves other releases of the repo alone', async () => {
    const mine = github.add('v1', [{ name: 'meins.zip' }], false)
    await link()
    expect(mine.assets).toHaveLength(1)
    expect(github.releases).toHaveLength(2)
  })

  it('turns the draft into a pre-release only when a draft gives no link', async () => {
    github.draftLinks = false
    expect(await link()).toMatchObject({ url: expect.any(String) })
    expect(github.releases[0]).toMatchObject({ draft: false, prerelease: true })
  })

  it('never shows a link that would ask for a login', async () => {
    github.openLinks = false
    expect(await link()).toEqual({ problem: 'link' })
  })

  it('never shows a link that is too long for a code a camera can read', async () => {
    github.padding = 'x'.repeat(1700)
    expect(await link()).toEqual({ problem: 'link' })
    github.padding = 'x'.repeat(900)
    expect(await link()).toMatchObject({ url: expect.any(String) })
  })

  it('says what is wrong with the access', async () => {
    expect(await link(REPO, 'falsch')).toEqual({ problem: 'token' })
    github.writable = false
    expect(await link()).toEqual({ problem: 'token' })
    expect(await link('../../user')).toEqual({ problem: 'token' })
    github.offline = true
    expect(await link()).toEqual({ problem: 'offline' })
  })

  it('knows when this package brings no phone app', async () => {
    share = new PhoneShare(NAME, async () => null, github)
    expect(await link()).toEqual({ problem: 'missing' })
    expect(github.log).toEqual([])
  })
})

describe('how long a link holds', () => {
  const at = (query: string) => (endOf(`https://signed.example/1?${query}`, NOW) - NOW) / 1000

  it('takes the earliest end and renews early when it finds none', () => {
    expect(at(`se=${encodeURIComponent('2027-01-13T16:23:00Z')}`)).toBe(180)
    expect(at(`se=${encodeURIComponent('2027-01-13T18:00:00Z')}&jwt=h.${base64({ exp: NOW / 1000 + 120 })}.s`)).toBe(120)
    expect(at('jwt=kaputt')).toBe(240)
    expect(at('')).toBe(240)
  })

  it('does not trust a PC clock that runs ahead or behind', () => {
    expect(at(`jwt=h.${base64({ nbf: NOW / 1000 - 3600, exp: NOW / 1000 - 3420 })}.s`)).toBe(180)
    expect(at(`se=${encodeURIComponent('2027-01-13T15:00:00Z')}`)).toBe(60)
  })
})
