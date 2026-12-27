import { useState } from 'react'
import { useT } from '../../../i18n'
import { Sheet } from '../../components/Sheet'
import { ui } from '../../state'
import { study } from '../play'

export function Report({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [note, setNote] = useState('')
  const send = () => {
    study.report(note.trim())
    ui.toast(t('learn.reported'))
    onClose()
  }
  return (
    <Sheet
      title={t('learn.reportTitle')}
      onClose={onClose}
      footer={
        <button className="btn btn--primary" onClick={send}>
          {t('learn.reportSend')}
        </button>
      }
    >
      <p className="sheet__intro">{t('learn.reportText')}</p>
      <textarea className="field field--area" autoFocus rows={3} value={note} placeholder={t('learn.reportExample')} onChange={(e) => setNote(e.target.value)} />
    </Sheet>
  )
}
