import type { TeamsBar } from '../src/platform/types'

export interface BarState {
  text: string
  action?: string
  back: boolean
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const color = (value: string) => (/^#[0-9a-f]{6}$/i.test(value) ? value : '#D97757')

export function barPage({ title, back, dark, accent }: TeamsBar): string {
  const [ground, text, line, over] = dark ? ['#262624', '#F5F4EF', '#45443F', '#3A3A37'] : ['#FAF9F5', '#1F1E1D', '#DEDCD1', '#EFEDE4']
  const page = `<!doctype html><meta charset="utf-8"><title>${escape(title)}</title><style>
*{box-sizing:border-box}
body{margin:0;height:100vh;display:flex;align-items:center;gap:10px;padding:0 12px;background:${ground};color:${text};border-bottom:1px solid ${line};font:14.5px/1.35 system-ui,sans-serif;overflow:hidden}
p{flex:1;margin:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
a{flex:none;display:grid;place-items:center;height:36px;border-radius:999px;color:inherit;text-decoration:none;outline-offset:2px}
a:focus-visible{outline:2px solid ${color(accent)}}
#back{width:36px}
#back:hover{background:${over}}
#go{padding:0 18px;background:${color(accent)};color:#1F1E1D;font-weight:600}
[hidden]{display:none!important}
</style>
<a id="back" href="ensemble:back" role="button" aria-label="${escape(back)}" hidden><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></a>
<p id="text" role="status"></p>
<a id="go" href="ensemble:go" role="button" hidden></a>
<script>
const at = (id) => document.getElementById(id)
function show(s) {
  at('text').textContent = s.text
  at('back').hidden = !s.back
  at('go').hidden = !s.action
  at('go').textContent = s.action || ''
}
</script>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(page)}`
}
