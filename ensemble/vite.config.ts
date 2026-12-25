import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }
import { bundleRunner } from './src/background/bundle.ts'
import { bundlePlan } from './src/core/cloud/bundle.ts'

const runner: Plugin = {
  name: 'ensemble-runner',
  apply: 'build',
  async generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'runners/background.js', source: await bundleRunner() })
  },
}

const CLOUD_PLAN = 'virtual:cloud-plan'
const cloudPlan: Plugin = {
  name: 'ensemble-cloud-plan',
  resolveId: (id) => (id === CLOUD_PLAN ? `\0${CLOUD_PLAN}` : null),
  load: async (id) => (id === `\0${CLOUD_PLAN}` ? `export default ${JSON.stringify(await bundlePlan())}` : null),
}

export default defineConfig({
  base: './',
  plugins: [react(), runner, cloudPlan],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist', target: 'es2023', chunkSizeWarningLimit: 2000 },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'electron/**/*.test.ts'],
    env: { TZ: 'Europe/Vienna' },
  },
})
