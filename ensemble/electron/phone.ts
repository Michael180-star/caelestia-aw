import { createHash } from 'node:crypto'
import { REPO_NAME } from '../src/core/github/api'
import type { Reply, Transport } from '../src/platform/request'
import type { PhoneLink, PhoneProblem } from '../src/platform/types'

export interface Api {
  send: Transport
  upload(req: { url: string; headers: Record<string, string>; body: Buffer }, onSent: (bytes: number) => void): Promise<Reply>
}

interface Asset {
  id: number
  name: string
  size: number
  state: string
  digest?: string | null
}

interface Release {
  id: number
  tag_name: string
  assets: Asset[]
}

const TAG = 'ensemble-app'
const MAGIC = 'PK\u0003\u0004'
const LONGEST_LINK = 1600
const LONGEST_MS = 4 * 60_000
const SHORTEST_MS = 60_000

class Problem extends Error {
  constructor(readonly problem: PhoneProblem) {
    super(problem)
  }
}

export class PhoneShare {
  private known: { size: number; digest: string } | null = null
  private running: Promise<PhoneLink | { problem: PhoneProblem }> | null = null

  constructor(
    private readonly name: string,
    private readonly read: () => Promise<Buffer | null>,
    private readonly api: Api,
  ) {}

  link(repo: string, token: string, onProgress: (share: number) => void, now = Date.now()): Promise<PhoneLink | { problem: PhoneProblem }> {
    this.running ??= this.share(repo, token, onProgress, now)
      .catch((e: unknown) => ({ problem: e instanceof Problem ? e.problem : ('offline' as const) }))
      .finally(() => (this.running = null))
    return this.running
  }

  private async share(repo: string, token: string, onProgress: (share: number) => void, now: number): Promise<PhoneLink> {
    if (!REPO_NAME.test(repo)) throw new Problem('token')
    const app = await this.fingerprint()
    const base = `https://api.github.com/repos/${repo}/releases`
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    const call = async <T>(method: string, path = '', body?: unknown) => read<T>(await this.api.send({ url: base + path, method, headers, body: body === undefined ? undefined : JSON.stringify(body) }))

    const release = (await call<Release[]>('GET', '?per_page=100')).find((r) => r.tag_name === TAG) ?? (await call<Release>('POST', '', { tag_name: TAG, name: 'Ensemble fürs Handy', draft: true }))
    const fits = (a: Asset) => a.name === this.name && a.state === 'uploaded' && a.size === app.size && (!a.digest || a.digest === app.digest)
    const drop = (assets: Asset[]) => Promise.all(assets.map((a) => call('DELETE', `/assets/${a.id}`)))
    const old = release.assets.filter((a) => a.name !== this.name)
    let asset = release.assets.find(fits)
    if (!asset) {
      await drop(release.assets.filter((a) => a.name === this.name))
      asset = await this.upload(`https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(this.name)}`, headers, onProgress)
    }
    await drop(old)

    const signed = async (id: number) => {
      const { location } = await this.api.send({ url: `${base}/assets/${id}`, method: 'GET', headers: { ...headers, Accept: 'application/octet-stream' } })
      if (!location?.startsWith('https://') || location.length > LONGEST_LINK) return null
      const start = await this.api.send({ url: location, method: 'GET', headers: { Range: 'bytes=0-3' } })
      return start.text.startsWith(MAGIC) ? location : null
    }
    let url = await signed(asset.id)
    if (!url) {
      await call('PATCH', `/${release.id}`, { draft: false, prerelease: true })
      url = await signed(asset.id)
    }
    if (!url) throw new Problem('link')
    return { url, until: endOf(url, now) }
  }

  private async fingerprint() {
    if (this.known) return this.known
    const data = await this.read()
    if (!data) throw new Problem('missing')
    return (this.known = { size: data.length, digest: `sha256:${createHash('sha256').update(data).digest('hex')}` })
  }

  private async upload(url: string, headers: Record<string, string>, onProgress: (share: number) => void): Promise<Asset> {
    const body = await this.read()
    if (!body) throw new Problem('missing')
    onProgress(0)
    return read<Asset>(await this.api.upload({ url, headers: { ...headers, 'Content-Type': 'application/vnd.android.package-archive' }, body }, (bytes) => onProgress(bytes / body.length)))
  }
}

function read<T>(res: Reply): T {
  if ([401, 403, 404].includes(res.status)) throw new Problem('token')
  if (res.status >= 300) throw new Error(`GitHub ${res.status}`)
  return (res.text ? JSON.parse(res.text) : null) as T
}

export function endOf(link: string, now: number): number {
  const query = new URL(link).searchParams
  const ends = [now + LONGEST_MS]
  const signed = Date.parse(query.get('se') ?? '')
  if (signed) ends.push(signed)
  try {
    const { exp, nbf } = JSON.parse(Buffer.from((query.get('jwt') ?? '').split('.')[1], 'base64url').toString()) as { exp?: number; nbf?: number }
    if (exp) ends.push(nbf ? now + (exp - nbf) * 1000 : exp * 1000)
  } catch {
    // Ohne lesbares Ende gilt die kürzere Annahme.
  }
  return Math.max(now + SHORTEST_MS, Math.min(...ends))
}
