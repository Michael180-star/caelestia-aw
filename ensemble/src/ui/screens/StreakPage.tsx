import { Shield } from 'lucide-react'
import { patchSettings } from '../../core/actions'
import { addDays } from '../../core/plan/days'
import { MILESTONES, SHIELDS_MAX } from '../../core/plan/streak'
import { progressOn } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { Row, Section } from '../components/Form'
import { Page } from '../components/Page'
import { useNow, useOutfit, usePlan, useStreak } from '../hooks'
import { Mascot } from '../mascot/Mascot'
import { OUTFITS } from '../mascot/outfits'
import { Month } from '../plan/Month'
import { figureOf } from '../plan/StreakCard'
import { streakNext, streakWords, weekdayName } from '../plan/words'
import { ui } from '../state'

const RECENT = 3

export function StreakPage() {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const motion = useEnsemble((s) => s.settings.motion)
  const now = useNow()
  const plan = usePlan()
  const streak = useStreak(now)
  const today = dayKey(now)
  const { line } = streakWords(streak, progressOn(plan, today), t)
  const rescued = streak.saved.filter((day) => streak.current > 0 && day >= streak.runs[streak.runs.length - 1][0] && day >= addDays(today, -RECENT)).at(-1)
  const days = (n: number) => t(n === 1 ? 'streak.countDay' : 'streak.countDays', { n })
  return (
    <Page title={t('screen.streak')} onBack={() => ui.set({ screen: ui.get().back, back: null })}>
      <div className="streak-hero">
        <Mascot activity={figureOf(streak)} animate={motion === 'full'} size={116} />
        <div>
          <p className="streak-hero__days">
            <strong>{streak.current}</strong> {t(streak.current === 1 ? 'streak.inRowOne' : 'streak.inRow')}
          </p>
          <p>{line}</p>
          <p className="streak-hero__next">{streakNext(streak, t)}</p>
          {(streak.pending || streak.today !== 'kept') && (
            <button className="btn btn--primary btn--small" onClick={() => ui.set({ screen: 'day', planDay: null })}>
              {t('screen.day')}
            </button>
          )}
        </div>
      </div>
      {rescued && (
        <p className="streak-saved">
          <Shield size={17} /> {t('streak.saved', { day: weekdayName(rescued, lang) })}
        </p>
      )}
      <Month plan={plan} streak={streak} now={now} onPick={(day) => ui.set({ screen: 'day', planDay: day === today ? null : day })} />
      <Section title={t('streak.outfits')} note={streak.reached > 0 && t('streak.outfitsNote')}>
        <Wardrobe reached={streak.reached} />
      </Section>
      <Section title={t('streak.rules')} note={t('streak.rulesText')}>
        <Row label={t('streak.best')}>
          <span className="streak-fact">{days(streak.best)}</span>
        </Row>
        <Row label={t('streak.shield')} hint={t('streak.shieldHint')}>
          <span className="shields" role="img" aria-label={t('streak.shieldCount', { n: streak.shields, max: SHIELDS_MAX })}>
            {Array.from({ length: SHIELDS_MAX }, (_, i) => (
              <Shield key={i} size={22} className={i < streak.shields ? 'is-full' : ''} />
            ))}
          </span>
        </Row>
      </Section>
    </Page>
  )
}

function Wardrobe({ reached }: { reached: number }) {
  const t = useT()
  const worn = useOutfit()
  return (
    <div className="wardrobe">
      {[0, ...MILESTONES].map((n) => {
        const name = t(OUTFITS[n]?.name ?? 'outfit.none')
        const locked = n > reached
        return (
          <button key={n} disabled={locked} aria-pressed={n === worn} title={locked ? t('streak.locked', { outfit: name, n }) : name} onClick={() => patchSettings({ outfit: n === reached ? null : n })}>
            <Mascot activity="wave" animate={false} size={44} outfit={n} shadow={locked} />
            {locked ? t('streak.countDays', { n }) : name}
          </button>
        )
      })}
    </div>
  )
}
