import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

export async function bundleRunner(): Promise<string> {
  const out = await build({
    entryPoints: [fileURLToPath(new URL('./main.ts', import.meta.url))],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    write: false,
    legalComments: 'none',
    logLevel: 'warning',
  })
  return out.outputFiles[0].text
}
