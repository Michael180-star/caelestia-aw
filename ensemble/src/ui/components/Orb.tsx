import { useEnsemble } from '../../core/store'
import { inQuietHours } from '../../core/time'
import { useT } from '../../i18n'
import { useNow } from '../hooks'

export type OrbState = 'idle' | 'working' | 'listening' | 'needs' | 'paused' | 'sleeping'

export function useOrbState(listening = false): OrbState {
  const now = useNow(60_000)
  const working = useEnsemble((s) => Object.values(s.jobs).some((j) => j.state === 'running'))
  const needs = useEnsemble((s) => Object.values(s.tasks).some((t) => !t.deletedAt && t.status === 'needs-you'))
  const paused = useEnsemble((s) => Object.values(s.jobs).some((j) => j.state === 'waiting'))
  const quiet = useEnsemble((s) => inQuietHours(s.settings.quietFrom, s.settings.quietTo, now))
  if (listening) return 'listening'
  if (working) return 'working'
  if (needs) return 'needs'
  if (paused) return 'paused'
  return quiet ? 'sleeping' : 'idle'
}

const WAVE = 'M-24 32q4-5 8 0t8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0'

export function Orb({ state, onClick, size = 72 }: { state: OrbState; onClick?: () => void; size?: number }) {
  const t = useT()
  return (
    <button className={`orb orb--${state}`} style={{ width: size, height: size }} onClick={onClick} aria-label={t(`orb.${state}`)} title={t(`orb.${state}`)}>
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <defs>
          <linearGradient id="orb-fade">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.25" stopColor="#fff" />
            <stop offset="0.75" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="orb-mask">
            <rect x="13" y="20" width="38" height="24" fill="url(#orb-fade)" />
          </mask>
        </defs>
        <circle className="orb__glow" cx="32" cy="32" r="16" />
        <circle className="orb__ring" cx="32" cy="32" r="19" />
        <circle className="orb__dot" cx="32" cy="32" r="12.5" />
        <g mask="url(#orb-mask)">
          <path className="orb__wave" d={WAVE} />
        </g>
        <text className="orb__z" x="44" y="22">z</text>
      </svg>
    </button>
  )
}
