import { useEffect } from 'react'
import { motion } from 'motion/react'
import { Download, ExternalLink, X } from 'lucide-react'
import type { Attachment } from '../../core/types'
import { useT } from '../../i18n'
import { useBack } from '../back'
import { useApp } from '../context'
import { Orb } from '../components/Orb'
import { ui } from '../state'
import { useImage, useOpenFile } from './Files'

export function Viewer({ file }: { file: Attachment }) {
  const t = useT()
  const app = useApp()
  const { url, failed, fail } = useImage(file)
  const open = useOpenFile()
  const close = () => ui.set({ viewer: null })
  const desktop = app.platform.kind === 'desktop'
  useBack(close)

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  useEffect(() => {
    if (!failed) return
    close()
    void open(file)
  }, [failed])

  return (
    <motion.div className="viewer" role="dialog" aria-label={file.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <header className="viewer__head">
        <span>{file.name}</span>
        <button className="icon-btn" onClick={() => void open(file)} aria-label={desktop ? t('files.open') : t('common.save')} title={desktop ? t('files.open') : t('common.save')}>
          {desktop ? <ExternalLink size={19} strokeWidth={1.7} /> : <Download size={19} strokeWidth={1.7} />}
        </button>
        <button className="icon-btn" onClick={close} aria-label={t('common.close')} autoFocus>
          <X size={21} strokeWidth={1.7} />
        </button>
      </header>
      <div className="viewer__stage" onClick={close}>
        {url ? <img src={url} alt={file.name} draggable={false} onError={fail} onClick={(e) => e.stopPropagation()} /> : <Orb state="working" />}
      </div>
    </motion.div>
  )
}
