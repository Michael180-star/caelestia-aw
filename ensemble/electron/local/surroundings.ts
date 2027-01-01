import { access, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readJson } from '../json'
import { houseRules, type ClaudeSettings, type HouseRules } from './options'

export interface Surroundings {
  guides: string[]
  skills: string[]
  rules: HouseRules
}

const exists = (path: string) => access(path).then(() => true, () => false)
const filled = (path: string) => readFile(path, 'utf8').then((text) => !!text.trim(), () => false)
const pick = async (list: string[], keep: (path: string) => Promise<boolean>) => (await Promise.all(list.map(async (x) => ((await keep(x)) ? [x] : [])))).flat()

async function skillsIn(dir: string): Promise<string[]> {
  return pick((await readdir(dir).catch(() => [])).sort(), (name) => exists(join(dir, name, 'SKILL.md')))
}

export async function surroundings(home: string, folders: string[]): Promise<Surroundings> {
  const project = folders[0]
  const [guides, skills, files] = await Promise.all([
    pick([join(home, 'CLAUDE.md'), ...folders.flatMap((f) => [join(f, 'CLAUDE.md'), join(f, '.claude', 'CLAUDE.md')])], filled),
    Promise.all([join(home, 'skills'), join(project, '.claude', 'skills')].map(skillsIn)),
    Promise.all([join(home, 'settings.json'), join(project, '.claude', 'settings.json'), join(project, '.claude', 'settings.local.json')].map((path) => readJson<ClaudeSettings>(path))),
  ])
  return { guides, skills: [...new Set(skills.flat())], rules: houseRules(files) }
}
