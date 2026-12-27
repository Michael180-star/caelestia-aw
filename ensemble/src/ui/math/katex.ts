import katex from 'katex'
import 'katex/contrib/mhchem'
import 'katex/dist/katex.min.css'
import { tidyTex } from '../../core/math'

export function typeset(tex: string, block: boolean): string | null {
  try {
    return katex.renderToString(tidyTex(tex), { displayMode: block, output: 'html', strict: 'ignore', trust: false })
  } catch {
    return null
  }
}
