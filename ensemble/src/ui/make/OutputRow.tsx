import { Code2, File, FileText, Globe, Image, Presentation, Sheet as SheetIcon } from 'lucide-react'
import type { Output, OutputKind } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { ui } from '../state'

export const KIND_ICON: Record<OutputKind, typeof File> = {
  document: FileText,
  sheet: SheetIcon,
  deck: Presentation,
  site: Globe,
  code: Code2,
  image: Image,
  other: File,
}

export function OutputRow({ output }: { output: Output }) {
  const t = useT()
  const app = useApp()
  const task = useEnsemble((s) => (output.taskId ? s.tasks[output.taskId] : undefined))
  const device = useEnsemble((s) => (output.where.type === 'local' ? s.devices[output.where.device]?.name : undefined))
  const Icon = KIND_ICON[output.kind]
  const where = output.where.type === 'cloud' ? t('output.cloud') : (device ?? t('output.pc'))
  const open = async () => {
    try {
      const result = await app.openOutput(output)
      if (result === 'elsewhere') ui.toast(t('output.elsewhere', { device: where }))
      if (result === 'saved') ui.toast(t('output.saved'))
    } catch (e) {
      ui.toast(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <button className="list-row" onClick={() => void open()}>
      <span className="glyph glyph--file">
        <Icon size={17} strokeWidth={1.6} />
      </span>
      <span className="list-row__text">
        <span className="list-row__title">{output.name}</span>
        <span className="list-row__sub">{[task?.title, where].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  )
}
