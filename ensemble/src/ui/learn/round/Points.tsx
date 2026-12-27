import { useT } from '../../../i18n'
import { Rich } from '../../math/Rich'

export function Points({ points, had, onChange }: { points: string[]; had: boolean[]; onChange: (had: boolean[]) => void }) {
  const t = useT()
  return (
    <fieldset className="points">
      <legend>{t('learn.points')}</legend>
      {points.map((p, i) => (
        <label key={i} className="points__one">
          <input type="checkbox" checked={!!had[i]} onChange={(e) => onChange(points.map((_, at) => (at === i ? e.target.checked : !!had[at])))} />
          <span>
            <Rich text={p} />
          </span>
        </label>
      ))}
    </fieldset>
  )
}
