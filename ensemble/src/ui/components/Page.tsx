import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { ChevronLeft } from 'lucide-react'
import { useT } from '../../i18n'
import { useBack } from '../back'

interface Props {
  title: ReactNode
  onBack: () => void
  action?: ReactNode
  children: ReactNode
  dock?: ReactNode
  roomy?: boolean
}

export function Page({ title, onBack, action, children, dock, roomy }: Props) {
  const t = useT()
  useBack(onBack)
  return (
    <motion.div className={`page${roomy ? ' page--roomy' : ''}`} initial={{ x: 24, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 24, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.2, 1] }}>
      <header className="page__head">
        <button className="round round--small" onClick={onBack} aria-label={t('common.back')}>
          <ChevronLeft size={20} />
        </button>
        {typeof title === 'string' ? <h1>{title}</h1> : <div className="page__title">{title}</div>}
        <div className="page__action">{action}</div>
      </header>
      <div className="page__body">{children}</div>
      {dock && <div className="page__dock">{dock}</div>}
    </motion.div>
  )
}
