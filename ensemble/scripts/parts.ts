import type { BuildOptions } from 'esbuild'

const common: BuildOptions = { bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning', legalComments: 'none' }
const banner = (name: string) => ({ js: `import { createRequire as ${name} } from 'node:module'; const require = ${name}(import.meta.url);` })

export const PARTS: BuildOptions[] = [
  { ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.mjs', format: 'esm', banner: banner('createRequire') },
  { ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs', format: 'cjs' },
  {
    ...common,
    entryPoints: ['electron/voice/worker.ts'],
    outfile: 'dist-electron/voice-worker.mjs',
    format: 'esm',
    external: ['electron', 'onnxruntime-node'],
    banner: banner('createRequireBanner'),
  },
]
