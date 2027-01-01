import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }
import { bundleRunner } from './src/background/bundle.ts'
import { bundleCloud } from './src/core/cloud/bundle.ts'

const runner: Plugin = {
  name: 'ensemble-runner',
  apply: 'build',
  async generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'runners/background.js', source: await bundleRunner() })
  },
}

const cloudHelper = (name: 'plan' | 'team' | 'page'): Plugin => {
  const id = `virtual:cloud-${name}`
  return {
    name: `ensemble-cloud-${name}`,
    resolveId: (wanted) => (wanted === id ? `\0${id}` : null),
    load: async (wanted) => (wanted === `\0${id}` ? `export default ${JSON.stringify(await bundleCloud(name))}` : null),
  }
}

const onlyWoff2: Plugin = {
  name: 'ensemble-formula-fonts',
  enforce: 'pre',
  transform: (code, id) => (/katex\.min\.css/.test(id) ? code.replace(/,url\([^)]*\.(?:woff|ttf)\) format\("[^"]*"\)/g, '') : null),
}

export default defineConfig({
  base: './',
  plugins: [react(), runner, onlyWoff2, cloudHelper('plan'), cloudHelper('team'), cloudHelper('page')],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist', target: 'es2023', chunkSizeWarningLimit: 2000 },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'electron/**/*.test.ts'],
    env: { TZ: 'Europe/Vienna' },
  },
})
