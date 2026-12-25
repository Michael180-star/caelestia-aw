import { useEffect, useState } from 'react'
import { File as FileIcon, FileText, Image, X } from 'lucide-react'
import type { Attachment } from '../../core/types'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { connectError } from '../errors'
import { fileSize } from '../format'
import { SpinnerIcon } from '../icons'
import { ui, useDraft } from '../state'

const PREVIEW_BYTES = 8 * 1024 * 1024
const NONE: string[] = []

const isImage = (f: Attachment) => f.type.startsWith('image/')

export function useImage(file: Attachment | null): { url: string | null; failed: boolean; fail: () => void } {
  const app = useApp()
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const fail = () => setFailed(true)
  useEffect(() => {
    if (!file) return
    let live = true
    let made = ''
    app.files.bytes(file).then((data) => {
      if (!live) return
      if (!data) return fail()
      made = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: file.type }))
      setUrl(made)
    }, () => live && fail())
    return () => {
      live = false
      URL.revokeObjectURL(made)
    }
  }, [app, file?.id])
  return { url, failed, fail }
}

export function useOpenFile(): (file: Attachment) => Promise<void> {
  const t = useT()
  const app = useApp()
  return async (file) => {
    try {
      const result = await app.openFile(file)
      if (result === 'gone') ui.toast(t('files.gone', { name: file.name }))
      if (result === 'saved') ui.toast(t('output.saved'))
    } catch (e) {
      ui.toast(connectError(t, e))
    }
  }
}

export function Tray({ target }: { target: string }) {
  const { files, loading } = useDraft(target)
  return <Files files={files} loading={loading} onRemove={(id) => ui.edit(target, { files: files.filter((f) => f.id !== id) })} />
}

export function Files({ files, loading = NONE, onRemove }: { files: Attachment[]; loading?: string[]; onRemove?: (id: string) => void }) {
  const t = useT()
  if (!files.length && !loading.length) return null
  return (
    <ul className="files">
      {files.map((f) => (
        <li key={f.id} className="files__item">
          <FileTile file={f} />
          {onRemove && (
            <button className="files__remove" onClick={() => onRemove(f.id)} aria-label={t('files.remove', { name: f.name })}>
              <X size={13} strokeWidth={2.4} />
            </button>
          )}
        </li>
      ))}
      {loading.map((id) => (
        <li key={id} className="files__item file file--loading">
          <SpinnerIcon size={18} className="spin" />
        </li>
      ))}
    </ul>
  )
}

function FileTile({ file }: { file: Attachment }) {
  const lang = useEnsemble((s) => s.settings.language)
  const image = isImage(file)
  const { url, failed, fail } = useImage(image && file.size <= PREVIEW_BYTES ? file : null)
  const open = useOpenFile()
  const onClick = () => (image && !failed ? ui.set({ viewer: file }) : void open(file))
  if (image && file.size <= PREVIEW_BYTES && !failed) {
    return (
      <button className="file file--image" onClick={onClick} aria-label={file.name} title={file.name}>
        {url && <img src={url} alt="" draggable={false} onError={fail} />}
      </button>
    )
  }
  const Icon = image ? Image : /pdf|text|document|msword/.test(file.type) ? FileText : FileIcon
  return (
    <button className="file" onClick={onClick} title={file.name}>
      <Icon size={18} strokeWidth={1.6} />
      <span className="file__text">
        <span className="file__name">{file.name}</span>
        <span className="file__size">{fileSize(file.size, lang)}</span>
      </span>
    </button>
  )
}
