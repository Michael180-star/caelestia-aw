import { useMemo } from 'react'
import { useEnsemble } from '../../../core/store'
import { useMedia } from '../../hooks'

const FONT = "font-family:'Hanken Grotesk',system-ui,sans-serif"

export function Figure({ svg, label }: { svg: string; label: string }) {
  const theme = useEnsemble((s) => s.settings.theme)
  const light = useMedia('(prefers-color-scheme: light)')
  const src = useMemo(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#888'
    const own = /xmlns=/.test(svg.slice(0, svg.indexOf('>'))) ? '' : ' xmlns="http://www.w3.org/2000/svg"'
    return `data:image/svg+xml,${encodeURIComponent(svg.replace(/<svg/i, `<svg${own} style="${FONT};color:${color}"`))}`
  }, [svg, theme, light])
  return <img className="figure" src={src} alt={label} />
}
