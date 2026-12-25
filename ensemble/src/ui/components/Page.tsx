import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { ChevronLeft } from 'lucide-react'
import { useT } from '../../i18n'
import { useBack } from '../back'

export function Page({ title, onBack, action, children }: { title: ReactNode; onBack: () => void; action?: ReactNode; children: ReactNode }) {
  const t = useT()
  useBack(onBack)
  return (
    <motion.div className="page" initial={{ x: 24, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 24, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.2, 1] }}>
      <header className="page__head">
        <button className="round round--small" onClick={onBack} aria-label={t('common.back')}>
          <ChevronLeft size={20} />
        </button>
        <h1>{title}</h1>
        <div className="page__action">{action}</div>
      </header>
      <div className="page__body">{children}</div>
    </motion.div>
  )
}
