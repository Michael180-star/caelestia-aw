import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Activity } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { CheckIcon, SpinnerIcon } from '../icons'
import { amount } from '../format'
import { activityLabel, activityText, stepCount } from './activity'

export function ActivityLine({ steps, live, tokens }: { steps: Activity[]; live?: string | null; tokens: number }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const [open, setOpen] = useState(false)
  const running = live ? steps.findLast((s) => s.status === 'running') : undefined
  const current = running ? activityText(t, running) : live ? activityLabel(t, live) : null
  if (!steps.length && !current) return null
  return (
    <div className={`activity${open ? ' is-open' : ''}`}>
      <button className="activity__head" onClick={() => setOpen((o) => !o)} disabled={!steps.length}>
        {current ? <SpinnerIcon size={14} className="spin" /> : <CheckIcon size={14} />}
        <span>
          {stepCount(t, steps.length)}
          {current && ` · ${current}`}
        </span>
        {steps.length > 0 && <ChevronDown size={14} className="activity__chev" />}
      </button>
      {open && (
        <ol className="activity__list">
          {steps.map((s) => (
            <li key={s.id} className={`is-${s.status}`}>
              {activityText(t, s)}
            </li>
          ))}
          {tokens > 0 && <li>{t('usage.tokens', { n: amount(tokens, lang) })}</li>}
        </ol>
      )}
    </div>
  )
}
