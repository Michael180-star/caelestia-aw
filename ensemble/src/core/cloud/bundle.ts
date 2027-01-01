import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

export async function bundleCloud(name: 'plan' | 'team' | 'page'): Promise<string> {
  const out = await build({
    entryPoints: [fileURLToPath(new URL(`./${name}.ts`, import.meta.url))],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    charset: 'utf8',
    write: false,
    legalComments: 'none',
    logLevel: 'warning',
  })
  return out.outputFiles[0].text
}
