import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Clock, Inbox, Info, RotateCw, Search, X, XCircle } from 'lucide-react'
import { label, statusTone } from '../lib/format'

// ---------------------------------------------------------------------
// Modal – focus trap, Esc closes only the top-most dialog, focus restored on close
// ---------------------------------------------------------------------
const modalStack: string[] = []
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({ title, children, footer, onClose, size, persistent }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; size?: 'wide' | 'xwide'
  /** Ignore backdrop clicks (payment screens) – close only via buttons or Esc. */
  persistent?: boolean
}) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    modalStack.push(id)
    // Initial focus: an autofocus field, else the first field, else the dialog itself
    const el = ref.current
    const first = el?.querySelector<HTMLElement>('[autofocus], .modal-body input, .modal-body select, .modal-body textarea')
    ;(first ?? el)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() }
      if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
        if (items.length === 0) return
        const firstItem = items[0], last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === firstItem) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); firstItem.focus() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(id)
      if (i >= 0) modalStack.splice(i, 1)
      opener?.focus?.()
    }
  }, [id])

  return (
    <div className="overlay" onMouseDown={(e) => !persistent && e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className={`modal ${size ?? ''}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
        <div className="modal-head">
          <h2 id={`${id}-title`}>{title}</h2>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close dialog"><X /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------
// Form field – label is programmatically linked to its control
// ---------------------------------------------------------------------
export function Field({ label: l, children, hint, full, required }: { label: string; children: ReactNode; hint?: ReactNode; full?: boolean; required?: boolean }) {
  const id = useId()
  const only = Children.count(children) === 1 && isValidElement(children) ? (children as ReactElement<any>) : null
  const linkable = only && typeof only.type === 'string' && ['input', 'select', 'textarea'].includes(only.type)
  const controlId = linkable ? (only!.props.id ?? id) : undefined
  const clean = l.replace(/\s*\*$/, '')
  const isReq = required || /\*$/.test(l)
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label htmlFor={controlId}>{clean}{isReq && <span className="req" aria-hidden="true">*</span>}{isReq && <span className="sr-only"> (required)</span>}</label>
      {linkable ? cloneElement(only!, { id: controlId, 'aria-describedby': hint ? `${id}-hint` : undefined, required: isReq || undefined }) : children}
      {hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  )
}

// ---------------------------------------------------------------------
// Badges – status is always shown with text AND an icon, never colour alone
// ---------------------------------------------------------------------
const TONE_ICON: Record<string, typeof Circle> = {
  success: CheckCircle2, warning: Clock, danger: XCircle, info: Info, neutral: Circle,
}

export function Badge({ children, tone, icon }: { children: ReactNode; tone?: string; icon?: boolean }) {
  const Icon = icon && tone ? TONE_ICON[tone] : null
  return <span className={`badge ${tone ?? ''}`}>{Icon && <Icon aria-hidden="true" />}{children}</span>
}

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return null
  return <Badge tone={statusTone(status)} icon>{label(status)}</Badge>
}

export function Stat({ label: l, value, sub, icon: Icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; icon?: typeof Circle; tone?: 'success' | 'warning' | 'danger' | 'info' }) {
  const toneStyle = tone ? { background: `var(--${tone}-bg)`, color: `var(--${tone})` } : undefined
  return (
    <div className="card stat">
      {Icon && <div className="stat-icon" style={toneStyle} aria-hidden="true"><Icon size={20} /></div>}
      <div className="stat-body">
        <div className="stat-label">{l}</div>
        <div className="stat-value">{value}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------
// Tabs – ARIA tablist with arrow-key navigation
// ---------------------------------------------------------------------
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = (i + d + tabs.length) % tabs.length
    onChange(tabs[next].id)
    ref.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus()
  }
  return (
    <div className="tabs" role="tablist" ref={ref}>
      {tabs.map((t, i) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1}
          className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)} onKeyDown={(e) => move(e, i)}>{t.label}</button>
      ))}
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <div className="search" style={{ minWidth: 220, flex: 1, maxWidth: 400 }}>
      <Search aria-hidden="true" />
      <input className="input" type="search" value={value} placeholder={placeholder ?? 'Search…'} aria-label={placeholder ?? 'Search'}
        autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

// ---------------------------------------------------------------------
// States: empty, loading, error
// ---------------------------------------------------------------------
export function Empty({ children, title, icon: Icon = Inbox, action }: { children?: ReactNode; title?: string; icon?: typeof Inbox; action?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <div className="empty-icon" aria-hidden="true"><Icon /></div>
      {title && <div className="empty-title">{title}</div>}
      {children && <div>{children}</div>}
      {action}
    </div>
  )
}

export function Spinner({ label: text = 'Loading…' }: { label?: string }) {
  return <div className="loading" role="status" aria-live="polite"><div className="spinner" aria-hidden="true" />{text}</div>
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <div className="empty-icon" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} aria-hidden="true"><AlertTriangle /></div>
      <div className="empty-title">Couldn't load this</div>
      <div>{message}</div>
      {onRetry && <button className="btn" onClick={onRetry}><RotateCw /> Try again</button>}
    </div>
  )
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
      <div className="spacer" />
      {children && <div className="actions">{children}</div>}
    </div>
  )
}

// ---------------------------------------------------------------------
// Data table – clickable rows are keyboard reachable (Tab + Enter/Space)
// ---------------------------------------------------------------------
export interface Column<T> { key: string; header: string; render?: (row: T) => ReactNode; num?: boolean; width?: number }

export function DataTable<T = any>({ columns, rows, onRowClick, empty, emptyTitle }: {
  columns: Column<T>[]; rows: T[]; onRowClick?: (row: T) => void; empty?: ReactNode; emptyTitle?: string
}) {
  if (rows.length === 0) return <Empty title={emptyTitle ?? 'Nothing here yet'}>{empty}</Empty>
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" className={c.num ? 'num' : ''} style={c.width ? { width: c.width } : undefined}>{c.header || <span className="sr-only">Actions</span>}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={(r as { id?: string }).id ?? i} className={onRowClick ? 'clickable' : ''}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={() => onRowClick?.(r)}
              onKeyDown={(e) => { if (onRowClick && (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onRowClick(r) } }}>
              {columns.map((c) => (
                <td key={c.key} className={c.num ? 'num' : ''}>
                  {c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Small async helper: load data, expose loading + reload. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setLoading(true)
    loader().then((d) => { if (alive) { setData(d); setError(null) } })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, loading, error, reload: () => setTick((t) => t + 1), setData }
}

export function Confirm({ title, message, onConfirm, onClose, danger, confirmText }: {
  title: string; message: ReactNode; onConfirm: () => void | Promise<void>; onClose: () => void; danger?: boolean; confirmText?: string
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`} disabled={busy}
        onClick={async () => { setBusy(true); try { await onConfirm(); onClose() } finally { setBusy(false) } }}>{busy ? 'Working…' : confirmText ?? 'Confirm'}</button>
    </>}>
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', gap: 12 }}>
        {danger && <AlertTriangle size={22} color="var(--danger)" aria-hidden="true" style={{ marginTop: 2 }} />}
        <div>{message}</div>
      </div>
    </Modal>
  )
}
