import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { encode } from 'uqr'
import { useT } from '../../i18n'
import { useBack } from '../back'

export function QrCode({ text, label }: { text: string; label: string }) {
  const t = useT()
  const [large, setLarge] = useState(false)
  return (
    <>
      <button className="qr" onClick={() => setLarge(true)} title={t('phone.zoom')}>
        <Code text={text} label={label} />
      </button>
      {large && createPortal(<Large text={text} label={label} onClose={() => setLarge(false)} />, document.body)}
    </>
  )
}

function Large({ text, label, onClose }: { text: string; label: string; onClose: () => void }) {
  const t = useT()
  const view = useRef<HTMLButtonElement>(null)
  useBack(onClose)

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const left = () => document.fullscreenElement || onClose()
    document.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', left)
    view.current?.requestFullscreen().catch(() => {})
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', left)
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  }, [])

  return (
    <button className="qr-large" ref={view} onClick={onClose} title={t('common.close')} autoFocus>
      <Code text={text} label={label} fill />
    </button>
  )
}

function Code({ text, label, fill = false }: { text: string; label: string; fill?: boolean }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: 'L', boostEcc: true, border: 4 })
    let d = ''
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`
      }),
    )
    return { size: qr.size, path: d }
  }, [text])
  const box = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const fit = () => {
      const { clientWidth, clientHeight } = box.current!
      const dots = (fill ? Math.min(clientWidth, clientHeight) : clientWidth) * devicePixelRatio
      setWidth((Math.max(1, Math.floor(dots / size)) * size) / devicePixelRatio)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [size, fill])

  return (
    <span className="qr__box" ref={box}>
      <svg viewBox={`0 0 ${size} ${size}`} width={width} height={width} role="img" aria-label={label} shapeRendering="crispEdges">
        <rect width={size} height={size} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
    </span>
  )
}
