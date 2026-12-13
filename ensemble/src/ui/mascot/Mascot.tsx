import { useEffect, useState } from 'react'
import { COLORS, FRAMES, HEIGHT, WIDTH, type Activity } from './sprites'

export function Mascot({ activity, animate = true, size = 32 }: { activity: Activity; animate?: boolean; size?: number }) {
  const [frame, setFrame] = useState(0)
  useEffect(() => {
    if (!animate) return
    const id = setInterval(() => setFrame((f) => (f + 1) % FRAMES[activity].length), activity === 'sleep' ? 1100 : 480)
    return () => clearInterval(id)
  }, [activity, animate])
  const pixels = FRAMES[activity][frame % FRAMES[activity].length]
  return (
    <svg className="mascot" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={(size * WIDTH) / HEIGHT} height={size} shapeRendering="crispEdges" aria-hidden>
      {pixels.map(([x, y, c], i) => (
        <rect key={i} x={x} y={y} width={1.02} height={1.02} fill={COLORS[c]} />
      ))}
    </svg>
  )
}
