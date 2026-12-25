import { useMemo } from 'react'
import { FileText, Globe, LayoutDashboard, Presentation, Sheet as SheetIcon, StickyNote } from 'lucide-react'
import type { Output } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT, type Key } from '../../i18n'
import { dayName } from '../format'
import { useNow } from '../hooks'
import { ui } from '../state'
import { OutputRow } from './OutputRow'

const QUICK: { key: Key; template: Key; Icon: typeof FileText }[] = [
  { key: 'make.document', template: 'make.documentTemplate', Icon: FileText },
  { key: 'make.sheet', template: 'make.sheetTemplate', Icon: SheetIcon },
  { key: 'make.deck', template: 'make.deckTemplate', Icon: Presentation },
  { key: 'make.site', template: 'make.siteTemplate', Icon: Globe },
  { key: 'make.dashboard', template: 'make.dashboardTemplate', Icon: LayoutDashboard },
  { key: 'make.whiteboard', template: 'make.whiteboardTemplate', Icon: StickyNote },
]

export function Make() {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const all = useEnsemble((s) => s.outputs)
  const now = useNow(60_000)
  const groups = useMemo(() => {
    const byDay = new Map<string, Output[]>()
    for (const o of Object.values(all).sort((a, b) => b.createdAt - a.createdAt)) {
      const day = new Date(o.createdAt).toDateString()
      byDay.set(day, [...(byDay.get(day) ?? []), o])
    }
    return [...byDay.values()]
  }, [all])

  return (
    <div className="view">
      <div className="view__head">
        <h1>{t('tab.make')}</h1>
      </div>
      <div className="quick">
        {QUICK.map(({ key, template, Icon }) => (
          <button key={key} className="quick__item" onClick={() => ui.openTask({ text: t(template) })}>
            <Icon size={22} strokeWidth={1.5} />
            <span>{t(key)}</span>
          </button>
        ))}
      </div>
      {!groups.length && <p className="empty">{t('make.empty')}</p>}
      {groups.map((items) => (
        <section key={items[0].id} className="list-section">
          <h2>{dayName(items[0].createdAt, now, lang, { today: t('time.today'), yesterday: t('time.yesterday') })}</h2>
          <div className="list">
            {items.map((o) => (
              <OutputRow key={o.id} output={o} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
