import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Paperclip } from 'lucide-react'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { CHAT, NEW, ui } from '../state'
import { dropTarget, incoming, pasted, receive } from './attach'

export function DropZone() {
  const t = useT()
  const app = useApp()
  const [target, setTarget] = useState<string | null>(null)

  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      const key = dropTarget(ui.get())
      e.dataTransfer.dropEffect = key ? 'copy' : 'none'
      setTarget(key)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setTarget(null)
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setTarget(null)
      void receive(app, incoming(e.dataTransfer))
    }
    const paste = (e: ClipboardEvent) => {
      const items = e.clipboardData ? pasted(e.clipboardData) : []
      if (!items.length || !dropTarget(ui.get())) return
      e.preventDefault()
      void receive(app, items)
    }
    window.addEventListener('dragenter', over)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', over)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [app])

  return (
    <AnimatePresence>
      {target && (
        <motion.div className="dropzone" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
          <div>
            <Paperclip size={26} strokeWidth={1.5} />
            <p>{t(target === CHAT ? 'files.dropChat' : target === NEW && !ui.get().newTask ? 'files.dropNew' : 'files.dropTask')}</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
