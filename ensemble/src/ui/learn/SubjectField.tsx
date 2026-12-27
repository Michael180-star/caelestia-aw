import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import { Field } from '../components/Form'

export function SubjectField({ value, names, hint, onChange }: { value: string; names: string[]; hint?: ReactNode; onChange: (value: string) => void }) {
  const t = useT()
  return (
    <Field label={t('learn.subject')} hint={hint}>
      {names.length > 0 && (
        <div className="when-kinds when-kinds--plain subject-chips" role="radiogroup">
          {names.map((x) => (
            <button key={x} role="radio" aria-checked={x === value} className={`when-kind${x === value ? ' is-on' : ''}`} onClick={() => onChange(x === value ? '' : x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      <input className="field" value={value} maxLength={60} placeholder={t('learn.subjectExample')} aria-label={t('learn.subject')} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
