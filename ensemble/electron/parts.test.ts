import { builtinModules } from 'node:module'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { PARTS } from '../scripts/parts'

it('looks up nothing at runtime that is missing in the finished package', async () => {
  const built = await Promise.all(PARTS.map((part) => build({ ...part, write: false, metafile: true })))
  const wanted = built.flatMap(({ metafile }) => Object.values(metafile.outputs).flatMap((out) => out.imports.filter((i) => i.external).map((i) => i.path)))
  expect([...new Set(wanted)].filter((path) => !path.startsWith('node:') && !builtinModules.includes(path)).sort()).toEqual(['electron', 'onnxruntime-node'])
})
