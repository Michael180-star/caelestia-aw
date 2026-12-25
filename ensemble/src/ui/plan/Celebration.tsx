import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { progressOn } from '../../core/plan/view'
import { store, useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT, type Translate } from '../../i18n'
import { useBack } from '../back'
import { useNow, usePlan, useStreak } from '../hooks'
import { Mascot } from '../mascot/Mascot'
import { OUTFITS } from '../mascot/outfits'
import { ui, useUi } from '../state'
import type { Cheer } from './cheer'
import { Chain } from './StreakCard'
import { streakTitle } from './words'

const PIECES = 34
const COLORS = ['var(--accent)', 'var(--needs)', 'var(--running)', 'var(--ok)']

export function celebrate(cheer: Cheer, t: Translate) {
  const days = streakTitle(cheer.days, t)
  if (cheer.late && !cheer.milestone) ui.toast(t('cheer.late', { streak: days }))
  else if (store.get().settings.motion === 'off') ui.toast(`${t('cheer.title')}. ${days}.`)
  else ui.set({ cheer })
}

export function Celebration() {
  const cheer = useUi((s) => s.cheer)
  return <AnimatePresence>{cheer && <Party key="party" {...cheer} />}</AnimatePresence>
}

function Party({ days, milestone }: Cheer) {
  const t = useT()
  const now = useNow()
  const plan = usePlan()
  const streak = useStreak(now)
  const lively = useEnsemble((s) => s.settings.motion === 'full')
  const [shown, setShown] = useState(lively ? days - 1 : days)
  const close = () => ui.set({ cheer: null })
  const outfit = milestone && OUTFITS[milestone]
  useBack(close)
  useEffect(() => {
    const id = setTimeout(() => setShown(days), 420)
    return () => clearTimeout(id)
  }, [days])
  return (
    <motion.div className="sheet-layer party-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="sheet-scrim" onClick={close} />
      <motion.section className="party" role="dialog" aria-modal aria-label={t('cheer.title')} initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 26 }}>
        {lively && <Confetti />}
        <Mascot activity="cheer" animate={lively} size={128} />
        <div className="party__days">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.strong key={shown} initial={{ y: 34, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -34, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 24 }}>
              {shown}
            </motion.strong>
          </AnimatePresence>
        </div>
        <h2>{t('cheer.title')}</h2>
        <p>{days === 1 ? t('cheer.first') : t('cheer.days', { n: days })}</p>
        {outfit && <p className="party__outfit">{t('cheer.outfit', { outfit: t(outfit.name) })}</p>}
        <Chain plan={plan} streak={streak} now={now} progress={progressOn(plan, dayKey(now))} />
        <button className="btn btn--primary btn--wide" autoFocus onClick={close}>
          {t('cheer.close')}
        </button>
      </motion.section>
    </motion.div>
  )
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: PIECES }, (_, i) => {
        const angle = (i / PIECES) * Math.PI * 2 + Math.random() * 0.4
        const reach = 90 + Math.random() * 130
        return { '--x': `${Math.round(Math.cos(angle) * reach)}px`, '--y': `${Math.round(Math.sin(angle) * reach * 0.8 - 60)}px`, '--turn': `${Math.round(Math.random() * 540 - 270)}deg`, '--wait': `${Math.round(Math.random() * 160)}ms`, background: COLORS[i % COLORS.length] } as CSSProperties
      }),
    [],
  )
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  )
}
