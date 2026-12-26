import { useState, type ReactNode } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { ui } from '../state'

export function Step({ n, title, done, children }: { n: number; title: ReactNode; done?: boolean; children?: ReactNode }) {
  return (
    <li className="guide-step">
      <span className={`guide-step__n${done ? ' is-done' : ''}`}>{done ? <Check size={14} /> : n}</span>
      <div className="guide-step__body">
        <strong className="guide-step__title">{title}</strong>
        {children}
      </div>
    </li>
  )
}

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const app = useApp()
  return (
    <button className="link-btn web-link" onClick={() => void app.platform.openExternal(href)}>
      {children} <ExternalLink size={13} />
    </button>
  )
}

export function CopyBox({ text, long }: { text: string; long?: boolean }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      ui.toast(t('common.copyFailed'))
    }
  }
  return (
    <div className={`copy-box${long ? ' copy-box--long' : ''}`}>
      <p>{text}</p>
      <button className="btn btn--ghost btn--small" onClick={() => void copy()}>
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('cloud.copied') : t('cloud.copy')}
      </button>
    </div>
  )
}
