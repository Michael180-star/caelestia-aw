import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import { useBack } from '../back'

export function Sheet({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children?: ReactNode; footer?: ReactNode }) {
  const t = useT()
  useBack(onClose)
  return (
    <motion.div className="sheet-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <div className="sheet-scrim" onClick={onClose} />
      <motion.section
        className="sheet"
        role="dialog"
        aria-modal
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 38 }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <header className="sheet__head">
          <div className="sheet__title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
            <X size={20} />
          </button>
        </header>
        {children && <div className="sheet__body">{children}</div>}
        {footer && <footer className="sheet__foot">{footer}</footer>}
      </motion.section>
    </motion.div>
  )
}
