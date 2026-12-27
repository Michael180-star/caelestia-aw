export function ReadyRing({ share, size = 40, quiet = false }: { share: number; size?: number; quiet?: boolean }) {
  const n = Math.round(share * 100)
  return (
    <span className={`ready-ring${quiet ? ' is-quiet' : ''}`} style={{ width: size, height: size, fontSize: size * 0.33 }} role="img" aria-label={`${n} %`}>
      <svg viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r="16" />
        {n > 0 && <circle cx="18" cy="18" r="16" pathLength="1" className="ready-ring__done" style={{ strokeDashoffset: 1 - share }} />}
      </svg>
      <span>{n}</span>
    </span>
  )
}
