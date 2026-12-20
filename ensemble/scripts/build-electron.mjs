import { build } from 'esbuild'

const common = { bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning', legalComments: 'none' }
const banner = (name) => ({ js: `import { createRequire as ${name} } from 'node:module'; const require = ${name}(import.meta.url);` })

const noSharp = {
  name: 'no-sharp',
  setup(b) {
    b.onResolve({ filter: /^sharp$/ }, () => ({ path: 'sharp', namespace: 'no-sharp' }))
    b.onLoad({ filter: /.*/, namespace: 'no-sharp' }, () => ({ contents: 'export default function sharp() { throw new Error("sharp fehlt") }' }))
  },
}

await Promise.all([
  build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.mjs', format: 'esm', banner: banner('createRequire') }),
  build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs', format: 'cjs' }),
  build({
    ...common,
    entryPoints: ['electron/voice/worker.ts'],
    outfile: 'dist-electron/voice-worker.mjs',
    format: 'esm',
    external: ['electron', 'onnxruntime-node'],
    plugins: [noSharp],
    banner: banner('createRequireBanner'),
  }),
])
