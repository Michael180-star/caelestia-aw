import { useEffect, useState } from 'react'
import { useOutfit } from '../hooks'
import { COLORS, drawn, HEIGHT, WIDTH, type Activity } from './sprites'

interface Props {
  activity: Activity
  animate?: boolean
  size?: number
  outfit?: number
  shadow?: boolean
}

export function Mascot({ activity, animate = true, size = 32, outfit, shadow }: Props) {
  const worn = useOutfit()
  const [frame, setFrame] = useState(0)
  useEffect(() => {
    if (!animate) return
    const id = setInterval(() => setFrame((f) => f + 1), activity === 'sleep' ? 1100 : 480)
    return () => clearInterval(id)
  }, [activity, animate])
  return (
    <svg className={`mascot${shadow ? ' mascot--shadow' : ''}`} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={(size * WIDTH) / HEIGHT} height={size} shapeRendering="crispEdges" aria-hidden>
      {drawn(activity, frame, outfit ?? worn).map(([x, y, c], i) => (
        <rect key={i} x={x} y={y} width={1.02} height={1.02} fill={COLORS[c]} />
      ))}
    </svg>
  )
}
