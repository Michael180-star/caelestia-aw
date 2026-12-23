import { describe, expect, it } from 'vitest'
import { fromBase64, fromUtf8, toBase64, utf8 } from '../base64'
import { createGitHub, gitBlobSha, GitHubError } from './api'
import { FakeGitHub } from './fake'

const client = (fake: FakeGitHub) => createGitHub({ repo: fake.repo, token: fake.token, fetch: fake.fetch })

describe('base64', () => {
  it('encodes like the standard alphabet and round-trips', () => {
    expect(['f', 'fo', 'foo', 'Mä'].map((t) => toBase64(utf8(t)))).toEqual(['Zg==', 'Zm8=', 'Zm9v', 'TcOk'])
    expect(toBase64(new Uint8Array([251, 255]), true)).toBe('-_8')
    for (const text of ['', 'a', 'ab', 'abc', 'Grüße aus Wien 🎻', 'x'.repeat(1001)]) expect(fromUtf8(fromBase64(toBase64(utf8(text))))).toBe(text)
    expect(fromBase64('-_8')).toEqual(new Uint8Array([251, 255]))
  })
})

describe('github client', () => {
  it('computes blob SHAs like git', async () => {
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
    expect(await gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
  })

  it('answers an unchanged ref with 304', async () => {
    const fake = new FakeGitHub({ 'README.md': 'hi' })
    const gh = client(fake)
    const first = await gh.ref('main')
    if (!first || first === 'unchanged') throw new Error('no ref')
    expect(await gh.ref('main', first.etag)).toBe('unchanged')
    fake.write({ 'a.txt': 'a' })
    expect(await gh.ref('main', first.etag)).not.toBe('unchanged')
  })

  it('commits a tree and refuses a stale parent', async () => {
    const fake = new FakeGitHub({ 'state/a.json': '1' })
    const gh = client(fake)
    const head = fake.head()!
    const { tree } = await gh.commit(head)
    const next = await gh.createCommit('ensemble: sync', await gh.createTree(tree, [{ path: 'state/b.json', content: '2' }, { path: 'state/a.json', sha: null }]), [head])
    fake.write({ 'other.txt': 'x' })
    expect(await gh.updateRef('main', next)).toBe(false)
    const rebased = await gh.createCommit('ensemble: sync', await gh.createTree((await gh.commit(fake.head()!)).tree, [{ path: 'state/b.json', content: '2' }]), [fake.head()!])
    expect(await gh.updateRef('main', rebased)).toBe(true)
    expect(fake.files()).toEqual({ 'state/a.json': '1', 'state/b.json': '2', 'other.txt': 'x' })
  })

  it('reads blobs, files and trees', async () => {
    const fake = new FakeGitHub({ 'state/a.json': '{"x":1}', 'memory/profil.md': '# Profil\n' })
    const gh = client(fake)
    const root = await gh.tree((await gh.commit(fake.head()!)).tree)
    expect(root.map((e) => [e.path, e.type])).toEqual([['memory', 'tree'], ['state', 'tree']])
    const state = await gh.tree(root.find((e) => e.path === 'state')!.sha)
    expect(await gh.blob(state[0].sha)).toBe('{"x":1}')
    expect(await gh.file('memory/profil.md', 'main')).toBe('# Profil\n')
    expect(await gh.file('memory/nope.md', 'main')).toBeNull()
  })

  it('stores binary files as blobs, commits them by sha and reads them back unchanged', async () => {
    const fake = new FakeGitHub({ 'README.md': 'hi' })
    const gh = client(fake)
    const photo = new Uint8Array([0xff, 0xd8, 0, 255, 10, 13, 128])
    const sha = await gh.createBlob(photo)
    const head = fake.head()!
    const next = await gh.createCommit('ensemble: files', await gh.createTree((await gh.commit(head)).tree, [{ path: 'uploads/f1/Foto 1.jpg', sha }]), [head])
    expect(await gh.updateRef('main', next)).toBe(true)
    expect(fake.bytes('uploads/f1/Foto 1.jpg')).toEqual(photo)
    expect(await gh.blobBytes(sha)).toEqual(photo)
    await expect(gh.blobBytes('0'.repeat(40))).rejects.toMatchObject({ status: 404 })
  })

  it('creates a file only once', async () => {
    const fake = new FakeGitHub({ 'README.md': 'hi' })
    const gh = client(fake)
    expect(await gh.createFile('claims/2026-12-19/x.json', '{"device":"a"}', 'ensemble: claim')).toBe('created')
    expect(await gh.createFile('claims/2026-12-19/x.json', '{"device":"b"}', 'ensemble: claim')).toBe('exists')
    expect(fake.files()['claims/2026-12-19/x.json']).toBe('{"device":"a"}')
  })

  it('handles an empty repo, run branches and errors', async () => {
    const fake = new FakeGitHub(null)
    const gh = client(fake)
    expect(await gh.ref('main')).toBeNull()
    expect(await gh.matchingRefs('claude/ensemble-')).toEqual({ refs: [], etag: null })
    expect(await gh.createFile('README.md', 'Ensemble', 'ensemble: setup')).toBe('created')
    fake.write({ 'alive.json': '{}' }, 'claude/ensemble-r1', { orphan: true })
    const runs = await gh.matchingRefs('claude/ensemble-')
    if (runs === 'unchanged') throw new Error('unexpected')
    expect(runs.refs.map((r) => r.branch)).toEqual(['claude/ensemble-r1'])
    expect(await gh.matchingRefs('claude/ensemble-', runs.etag)).toBe('unchanged')
    await gh.deleteRef('claude/ensemble-r1')
    await gh.deleteRef('claude/ensemble-r1')
    expect(fake.refs.has('claude/ensemble-r1')).toBe(false)
    fake.failures.push({ method: 'GET', path: /^$/, status: 403, message: 'rate limit', headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000000000' } })
    const err = await gh.repoInfo().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(GitHubError)
    expect((err as GitHubError).retryAt).toBe(2_000_000_000_000)
    expect(await createGitHub({ repo: fake.repo, token: 'wrong', fetch: fake.fetch }).repoInfo().catch((e: GitHubError) => e.status)).toBe(401)
  })
})
