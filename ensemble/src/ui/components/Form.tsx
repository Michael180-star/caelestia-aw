import type { ReactNode } from 'react'
import { Check } from 'lucide-react'

export function Section({ title, children, note }: { title?: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="form-section">
      {title && <h2>{title}</h2>}
      <div className="card">{children}</div>
      {note && <p className="form-note">{note}</p>}
    </section>
  )
}

export function Row({ label, hint, children, onClick, stack }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; onClick?: () => void; stack?: boolean }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={`row-item${onClick ? ' row-item--action' : ''}${stack ? ' row-item--stack' : ''}`} onClick={onClick}>
      <span className="row-item__text">
        <span className="row-item__label">{label}</span>
        {hint && <span className="row-item__hint">{hint}</span>}
      </span>
      {children && <span className="row-item__control">{children}</span>}
    </Tag>
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`toggle${on ? ' is-on' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!on)
      }}
    >
      <span />
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? 'is-active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Choice<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className="row-item row-item--action" onClick={() => onChange(o.value)}>
          <span className="row-item__text">{o.label}</span>
          {o.value === value && <Check size={18} className="row-item__check" />}
        </button>
      ))}
    </div>
  )
}

export function Select<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="field-wrap">
      <span className="field-wrap__label">{label}</span>
      {children}
      {hint && <span className="field-wrap__hint">{hint}</span>}
    </div>
  )
}

export function Slider({ value, min, max, step = 1, onChange, format }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <span className="slider">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{format ? format(value) : value}</output>
    </span>
  )
}
