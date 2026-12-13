import { AnimatePresence } from 'motion/react'
import { useT } from '../../i18n'
import { ui, useUi } from '../state'
import { Sheet } from './Sheet'

export function Ask() {
  const t = useT()
  const ask = useUi((s) => s.ask)
  const answer = (ok: boolean) => {
    ask?.resolve(ok)
    ui.set({ ask: null })
  }
  return (
    <AnimatePresence>
      {ask && (
        <Sheet
          key="ask"
          title={ask.text}
          onClose={() => answer(false)}
          footer={
            <>
              <button className="btn btn--ghost" onClick={() => answer(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--ghost btn--danger" autoFocus onClick={() => answer(true)}>
                {ask.action}
              </button>
            </>
          }
        />
      )}
    </AnimatePresence>
  )
}
