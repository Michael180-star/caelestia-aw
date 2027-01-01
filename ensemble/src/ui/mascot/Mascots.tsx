import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useEnsemble } from '../../core/store'
import { inQuietHours } from '../../core/time'
import type { MascotFrequency } from '../../core/types'
import { useNow } from '../hooks'
import { Mascot } from './Mascot'
import type { Activity } from './sprites'

const EVERY: Record<Exclude<MascotFrequency, 'off'>, number> = { rare: 7 * 60_000, sometimes: 3 * 60_000, often: 75_000 }
const STAY_MS = 8_000
const IDLE: Activity[] = ['coffee', 'read', 'water', 'coffee', 'read']
const BUSY: Activity[] = ['type', 'read', 'type']

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

export function Mascots() {
  const frequency = useEnsemble((s) => s.settings.mascots)
  const motionLevel = useEnsemble((s) => s.settings.motion)
  const effort = useEnsemble((s) => s.settings.taskEffort)
  const working = useEnsemble((s) => Object.values(s.jobs).some((j) => j.state === 'running'))
  const paused = useEnsemble((s) => Object.values(s.jobs).some((j) => j.state === 'waiting'))
  const quietFrom = useEnsemble((s) => s.settings.quietFrom)
  const quietTo = useEnsemble((s) => s.settings.quietTo)
  const now = useNow(60_000)
  const done = useEnsemble((s) => Object.values(s.tasks).filter((t) => t.status === 'done').length)
  const brief = useEnsemble((s) => Object.values(s.messages).filter((m) => m.kind === 'brief').length)
  const [visit, setVisit] = useState<{ activity: Activity; key: number } | null>(null)
  const seen = useRef({ done, brief })
  const off = frequency === 'off' || motionLevel === 'off'

  const show = (activity: Activity) => setVisit({ activity, key: Date.now() })

  useEffect(() => {
    const before = seen.current
    seen.current = { done, brief }
    if (off) return
    if (done > before.done) show('cheer')
    else if (brief > before.brief) show('wave')
  }, [done, brief, off])

  useEffect(() => {
    if (off) return
    const id = setInterval(
      () => {
        if (Math.random() < 0.35) return
        show(working ? (effort === 'max' ? 'guitar' : pick(BUSY)) : pick(IDLE))
      },
      EVERY[frequency as Exclude<MascotFrequency, 'off'>],
    )
    return () => clearInterval(id)
  }, [off, frequency, working, effort])

  useEffect(() => {
    if (!visit) return
    const id = setTimeout(() => setVisit(null), STAY_MS)
    return () => clearTimeout(id)
  }, [visit])

  const resting = !off && (paused || inQuietHours(quietFrom, quietTo, now)) && !working
  const activity = visit?.activity ?? (resting ? 'sleep' : null)

  return (
    <div className="mascots" aria-hidden>
      <AnimatePresence>
        {activity && (
          <motion.div key={visit?.key ?? 'rest'} className="mascots__spot" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.35 }}>
            <Mascot activity={activity} animate={motionLevel === 'full'} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
