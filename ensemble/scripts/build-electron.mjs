import { build } from 'esbuild'
import { PARTS } from './parts.ts'

await Promise.all(PARTS.map((part) => build(part)))
