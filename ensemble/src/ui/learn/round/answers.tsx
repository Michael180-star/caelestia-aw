import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Check, X } from 'lucide-react'
import { showNumber } from '../../../core/learn/calc'
import { readEquation, tally } from '../../../core/learn/chem'
import { workOut } from '../../../core/learn/check'
import { GAP } from '../../../core/learn/format'
import { spoken } from '../../../core/math'
import type { Given, Play, Turn, Verdict } from '../../../core/learn/turn'
import { useEnsemble } from '../../../core/store'
import { useT } from '../../../i18n'
import { Rich } from '../../math/Rich'
import { ui, useDraft } from '../../state'
import { DictateButton, DictateState } from '../../voice/Dictate'
import { pointIn } from '../session'
import { clear, tap, usedBricks } from '../taps'

export const EXPLAIN = 'explain'

export interface Props<T extends Play['type'] = Play['type']> {
  turn: Turn
  play: Extract<Play, { type: T }>
  given: Extract<Given, { type: T }>
  told: Verdict | null
  helped: boolean
  give: (given: Given) => void
}

const SLIM = 13
const GLUED = /^[.,;:!?)\]…“”»%-]{0,3}/
const SPRING = { type: 'spring', stiffness: 520, damping: 42 } as const
const TYPED = { autoCapitalize: 'none', autoCorrect: 'off', autoComplete: 'off', spellCheck: false } as const
const mark = (right: boolean) => (right ? ' is-right' : ' is-wrong')
const Mark = ({ right }: { right: boolean }) => (right ? <Check size={16} strokeWidth={2.6} /> : <X size={16} strokeWidth={2.6} />)

export function Pick({ play, given, told, give }: Props<'pick'>) {
  return (
    <div className="options" role={play.many ? 'group' : 'radiogroup'}>
      {play.options.map((o, i) => {
        const on = given.picks.includes(i)
        const state = !told ? (on ? ' is-on' : '') : o.right || on ? mark(o.right) : ' is-off'
        return (
          <button key={i} role={play.many ? 'checkbox' : 'radio'} aria-checked={on} className={`option${state}`} disabled={!!told} onClick={() => give(tap(play, given, i))}>
            <span className={`option__key${told && (o.right || on) ? '' : ' option__key--digit'}`}>{told && (o.right || on) ? <Mark right={o.right} /> : i + 1}</span>
            <span className="option__text">
              <Rich text={o.text} />
              {told && on && !o.right && o.why && (
                <small>
                  <Rich text={o.why} />
                </small>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function Write({ given, told, give }: Props<'write'>) {
  const t = useT()
  return <input className={`field answer${told ? mark(told.right) : ''}`} autoFocus readOnly={!!told} value={given.text} placeholder={t('learn.answer')} aria-label={t('learn.answer')} {...TYPED} onChange={(e) => give({ ...given, text: e.target.value })} />
}

export function Gaps({ turn, play, given, told, give }: Props<'gaps'>) {
  const t = useT()
  const pieces = turn.ask.split(new RegExp(GAP.source))
  const words = pieces.filter((_, i) => i % 2 === 0)
  const used = play.bricks ? usedBricks(play.bricks, given.texts) : []
  const next = given.texts.indexOf('')
  const gap = (i: number): ReactNode => {
    const text = given.texts[i]
    if (told) {
      const fine = told.each?.[i] ?? told.right
      return (
        <span className="gap-told">
          {!fine && text && <del>{text}</del>}
          <ins className={fine ? 'is-right' : ''}>
            <Rich text={fine ? text : play.wanted[i][0]} />
          </ins>
        </span>
      )
    }
    if (play.bricks) {
      return (
        <button className={`gap${text ? ' is-full' : i === next ? ' is-next' : ''}`} aria-label={t('learn.gap', { n: i + 1 })} onClick={() => give(clear(given, i))}>
          {text ? <Rich text={text} /> : '\u00a0'}
        </button>
      )
    }
    return <input className="gap gap--typed" autoFocus={i === 0} value={text} style={{ width: `${Math.max(6, text.length + 2)}ch` }} aria-label={t('learn.gap', { n: i + 1 })} {...TYPED} onChange={(e) => give({ ...given, texts: given.texts.map((x, at) => (at === i ? e.target.value : x)) })} />
  }
  return (
    <>
      <p className="study__ask study__ask--gaps">
        {words.map((text, i) => {
          const sign = i ? GLUED.exec(text)![0] : ''
          return (
            <Fragment key={i}>
              {i > 0 && (
                <span className={told ? undefined : 'keep'}>
                  {gap(i - 1)}
                  {sign}
                </span>
              )}
              <Rich text={text.slice(sign.length)} />
            </Fragment>
          )
        })}
      </p>
      {play.bricks && !told && (
        <div className="bricks">
          {play.bricks.map((b, i) => (
            <button key={i} className={`brick${used[i] ? ' is-used' : ''}`} onClick={() => give(tap(play, given, i))}>
              <Rich text={b} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

export function Pairs({ play, given, told, give }: Props<'pairs'>) {
  const [picked, setPicked] = useState<number | null>(null)
  const at = picked ?? given.to.indexOf(null)
  const right = told ? play.wanted : play.right.map((_, i) => i)
  return (
    <div className="pairs">
      <div className="pairs__side">
        {play.left.map((text, i) => (
          <button
            key={i}
            className={`option option--small${told ? mark(!!told.each?.[i]) : i === at ? ' is-next' : given.to[i] === null ? '' : ' is-on'}`}
            disabled={!!told}
            onClick={() => {
              if (given.to[i] !== null) give(clear(given, i))
              setPicked(i)
            }}
          >
            {(told || given.to[i] !== null) && <span className="option__key">{told ? <Mark right={!!told.each?.[i]} /> : i + 1}</span>}
            <span className="option__text">
              <Rich text={text} />
            </span>
          </button>
        ))}
      </div>
      <div className="pairs__side">
        {right.map((j, row) => {
          const partner = given.to.indexOf(j)
          return (
            <motion.button
              key={j}
              layout
              transition={SPRING}
              className={`option option--small${told ? mark(!!told.each?.[row]) : partner === -1 ? '' : ' is-on'}`}
              disabled={!!told}
              onClick={() => {
                give(tap(play, given, j, at === -1 ? undefined : at))
                setPicked(null)
              }}
            >
              {!told && partner !== -1 && <span className="option__key">{partner + 1}</span>}
              <span className="option__text">
                <Rich text={play.right[j]} />
              </span>
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}

export function Sort({ play, given, told, give }: Props<'sort'>) {
  const t = useT()
  const [picked, setPicked] = useState<number | null>(null)
  const open = given.to.flatMap((to, i) => (to === null ? [i] : []))
  const at = picked ?? open[0] ?? -1
  const put = (group: number) => {
    if (told || at === -1) return
    give(tap(play, given, group, at))
    setPicked(null)
  }
  const chip = (i: number, state: string, act?: () => void) => (
    <motion.button key={i} layoutId={`sort-${i}`} transition={SPRING} className={`brick${state}`} disabled={!act} onClick={act}>
      <Rich text={play.items[i]} />
    </motion.button>
  )
  return (
    <div className="sort">
      {!told && (
        <div className="bricks" aria-label={t('learn.left')}>
          {open.map((i) => chip(i, i === at ? ' is-next' : '', () => setPicked(i)))}
        </div>
      )}
      <div className={`bins bins--${play.groups.length}${play.items.some((x) => spoken(x).length > SLIM) ? ' bins--long' : ''}`}>
        {play.groups.map((name, g) => (
          <div key={g} className="bin" onClick={(e) => e.target === e.currentTarget && put(g)}>
            <button className="bin__name" disabled={!!told || at === -1} onClick={() => put(g)}>
              <Rich text={name} />
            </button>
            {play.items.flatMap((_, i) => {
              if (told) return play.wanted[i] === g ? [chip(i, mark(!!told.each?.[i]))] : []
              return given.to[i] === g
                ? [
                    chip(i, ' is-on', () => {
                      give(clear(given, i))
                      setPicked(i)
                    }),
                  ]
                : []
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

export function Order({ play, given, told, give }: Props<'order'>) {
  const list = told ? play.wanted : play.steps.map((_, i) => i)
  return (
    <ol className="options">
      {list.map((i, row) => {
        const n = given.order.indexOf(i)
        const fine = !!told?.each?.[row]
        return (
          <motion.li key={i} layout transition={SPRING}>
            <button className={`option${told ? mark(fine) : n === -1 ? '' : ' is-on'}`} disabled={!!told} onClick={() => give(tap(play, given, i))}>
              <span className="option__key">{told ? row + 1 : n === -1 ? '' : n + 1}</span>
              <span className="option__text">
                <Rich text={play.steps[i]} />
              </span>
            </button>
          </motion.li>
        )
      })}
    </ol>
  )
}

const KEYS = ['·', '/', '^', '10^', '(', ')', '-', 'lg(']

export function Calc({ play, given, told, give }: Props<'calc'>) {
  const t = useT()
  const point = useEnsemble((s) => pointIn(s.settings.language))
  const input = useRef<HTMLInputElement>(null)
  const sum = /[*/^+()·:]|\d\s*-|lg|sqrt/.test(given.text) ? workOut(given.text) : null
  const type = (key: string) => {
    const el = input.current
    if (!el) return
    const [from, to] = [el.selectionStart ?? given.text.length, el.selectionEnd ?? given.text.length]
    give({ ...given, text: given.text.slice(0, from) + key + given.text.slice(to) })
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(from + key.length, from + key.length)
    })
  }
  return (
    <div className="calc">
      <label className={`field answer calc__field${told ? mark(told.right) : ''}`}>
        <input ref={input} autoFocus readOnly={!!told} inputMode="decimal" value={given.text} placeholder={t('learn.result')} aria-label={t('learn.result')} {...TYPED} onChange={(e) => give({ ...given, text: e.target.value })} />
        {play.unit && (
          <span>
            <Rich text={play.unit} />
          </span>
        )}
      </label>
      {!told && (
        <>
          <p className="calc__sum" aria-live="polite">
            {sum === null ? '' : `= ${showNumber(sum, { digits: 5, point })}`}
          </p>
          <div className="keys">
            {KEYS.map((key) => (
              <button key={key} tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={() => type(key)}>
                {key}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function Balance({ turn, play, given, told, helped, give }: Props<'balance'>) {
  const t = useT()
  const numbers = given.texts.map((x) => (/^\d+$/.test(x.trim()) ? Number(x) : 1))
  const rows = helped && !told && turn.ex.kind === 'balance' ? tally(readEquation(turn.ex.equation), numbers) : []
  const species = (text: string, i: number) => {
    const fine = play.wanted[i] === numbers[i]
    return (
      <span key={i} className="balance__part">
        {i > 0 && i !== play.left && <span className="balance__plus">+</span>}
        {told ? (
          <strong className={fine ? 'is-right' : 'is-wrong'}>{play.wanted[i] === 1 ? '' : play.wanted[i]}</strong>
        ) : (
          <input className="field" autoFocus={i === 0} inputMode="numeric" maxLength={2} value={given.texts[i]} placeholder="1" aria-label={t('learn.numberOf', { what: text })} {...TYPED} onChange={(e) => give({ ...given, texts: given.texts.map((x, at) => (at === i ? e.target.value : x)) })} />
        )}
        <Rich text={`$\\ce{${text}}$`} />
      </span>
    )
  }
  return (
    <>
      <div className="balance">
        <span className="balance__side">{play.parts.slice(0, play.left).map(species)}</span>
        <span className="balance__arrow">
          <Rich text={`$\\ce{${play.arrow}}$`} />
        </span>
        <span className="balance__side">{play.parts.slice(play.left).map((text, i) => species(text, i + play.left))}</span>
      </div>
      {rows.length > 0 && (
        <table className="tally">
          <tbody>
            {rows.map((r) => (
              <tr key={r.what} className={r.left === r.right ? 'is-right' : ''}>
                <th>{r.what === 'charge' ? t('learn.charge') : r.what}</th>
                <td>{r.left}</td>
                <td>{r.right}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

export function Explain({ given, give }: Props<'explain'>) {
  const t = useT()
  const { text } = useDraft(EXPLAIN)
  const latest = useRef(given)
  latest.current = given
  useEffect(() => {
    if (text !== latest.current.text) give({ ...latest.current, text })
  }, [text, give])
  return (
    <div className="explain">
      <DictateState target={EXPLAIN} />
      <textarea className="field field--area" autoFocus rows={5} value={text} placeholder={t('learn.ownWords')} aria-label={t('learn.ownWords')} onChange={(e) => ui.edit(EXPLAIN, { text: e.target.value })} />
      <DictateButton target={EXPLAIN} />
    </div>
  )
}
