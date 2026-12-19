const MANIFEST = new Set(['$schema', 'name', 'description', 'version', 'author', 'homepage', 'repository', 'license', 'keywords'])

const plainTop = (entry: string) => entry === '.claude-plugin' || entry === 'skills' || entry === 'LICENSE' || /\.(md|txt)$/i.test(entry)
const frontmatter = (text: string) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''

export function skillsOnly(top: string[], manifest: object, skills: string[]): boolean {
  return top.every(plainTop) && Object.keys(manifest).every((key) => MANIFEST.has(key)) && skills.every((text) => !/^(allowed-tools|hooks)\s*:/im.test(frontmatter(text)))
}
