import type { GitHub, TreeEntry } from '../github/api'
import { gptBranch, runFiles, type GptAnswer, type Order } from './chatgpt'
import { runBranch } from './protocol'

const ATTACHED = 'antwort'

export async function openOrder(gh: GitHub, base: string, run: string, order: Order): Promise<{ number: number; url: string }> {
  const head = gptBranch(run)
  const main = await gh.ref(base)
  if (!main || main === 'unchanged') throw new Error(`branch ${base} missing`)
  const tree = await gh.createTree((await gh.commit(main.sha)).tree, [{ path: order.path, content: order.file }])
  await gh.createRef(head, await gh.createCommit('ensemble: auftrag', tree, [main.sha]))
  try {
    return await gh.openPull({ title: order.title, body: order.body, head, base })
  } catch (e) {
    await gh.deleteRef(head).catch(() => undefined)
    throw e
  }
}

export async function closeOrder(gh: GitHub, run: string, pr: number | undefined): Promise<void> {
  if (pr) await gh.closePull(pr).catch(() => undefined)
  await gh.deleteRef(gptBranch(run)).catch(() => undefined)
}

async function attached(gh: GitHub, branch: string): Promise<TreeEntry[]> {
  const head = await gh.ref(branch)
  if (!head || head === 'unchanged') return []
  const dir = (await gh.tree((await gh.commit(head.sha)).tree)).find((e) => e.path === ATTACHED && e.type === 'tree')
  return dir ? (await gh.tree(dir.sha, true)).filter((e) => e.type === 'blob') : []
}

export async function publishAnswer(gh: GitHub, run: string, job: string, answer: GptAnswer, now: number): Promise<string | null> {
  const files = runFiles(run, job, answer, now)
  const known = new Set(files.map((f) => f.path))
  const more = (await attached(gh, gptBranch(run))).map((e) => ({ path: `out/${job}/files/${e.path.replaceAll('/', '-')}`, sha: e.sha })).filter((f) => !known.has(f.path))
  const commit = await gh.createCommit('ensemble: cloud', await gh.createTree(null, [...files, ...more]), [])
  return (await gh.createRef(runBranch(run), commit)) ? commit : null
}
