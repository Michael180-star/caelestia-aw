import { solutionOf, type Turn, type Verdict } from '../../../core/learn/turn'
import { useEnsemble } from '../../../core/store'
import { useT } from '../../../i18n'
import { Prose, Rich } from '../../math/Rich'
import { pointIn } from '../session'
import { noteText } from '../words'

const SHOWS_ITSELF = new Set(['pick', 'gaps', 'pairs', 'sort', 'order', 'balance'])

export function Solution({ turn, given }: { turn: Turn; given?: string }) {
  const point = useEnsemble((s) => pointIn(s.settings.language))
  const t = useT()
  return (
    <>
      {given && (
        <div className="told__pair">
          <span>{t('learn.yours')}</span>
          <Prose text={given} />
        </div>
      )}
      <div className="told__pair is-right">
        <span>{t('learn.solution')}</span>
        <Prose text={solutionOf(turn, point)} />
      </div>
    </>
  )
}

export function Reasons({ turn }: { turn: Turn }) {
  const t = useT()
  return (
    <>
      {turn.steps.length > 0 && (
        <ol className="told__steps">
          {turn.steps.map((step, i) => (
            <li key={i}>
              <Rich text={step} />
            </li>
          ))}
        </ol>
      )}
      {turn.why && <Prose className="told__why" text={turn.why} />}
      {turn.ex.source && <p className="told__source">{t('learn.from', { source: turn.ex.source })}</p>}
    </>
  )
}

export function Told({ turn, told }: { turn: Turn; told: Verdict }) {
  const t = useT()
  return (
    <div className="told">
      {told.note && (
        <p className="told__note">
          <Rich text={noteText(told.note, t)} />
        </p>
      )}
      {!told.right && !SHOWS_ITSELF.has(turn.play.type) && <Solution turn={turn} />}
      <Reasons turn={turn} />
    </div>
  )
}
