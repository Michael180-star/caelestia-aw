import { useMemo } from 'react'
import { freshIn } from '../../core/learn/material'
import type { Place } from '../../core/learn/teams'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { ui } from '../state'
import { barTexts } from './folder'

export function useFolder(id: string) {
  const t = useT()
  const app = useApp()
  const subject = useEnsemble((s) => s.subjects[id])
  const shelf = useEnsemble((s) => s.shelves[id])
  const status = useEnsemble((s) => s.shelfStatus[id])
  const fresh = useMemo(() => (subject ? freshIn(subject, shelf) : []), [subject, shelf])
  const connect = (from: Place | null) =>
    void app.material.connect(id, from, barTexts(t)).then((ok) => {
      if (ok && !from) ui.set((s) => ({ folder: { add: s.folder?.add, id } }))
    }, ui.fail)
  return { subject, shelf, status, fresh, problem: status === 'loading' ? undefined : status, connect }
}
