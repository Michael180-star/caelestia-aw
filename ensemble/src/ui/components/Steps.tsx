import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { useApp } from '../context'

export function Step({ n, title, children }: { n: number; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="guide-step">
      <span className="guide-step__n">{n}</span>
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
