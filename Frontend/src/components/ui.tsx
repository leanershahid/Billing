import { useEffect, useState, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { label, statusTone } from '../lib/format'

export function Modal({ title, children, footer, onClose, size, persistent }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; size?: 'wide' | 'xwide'
  /** Ignore backdrop clicks (payment screens) – close only via buttons or Esc. */
  persistent?: boolean
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => !persistent && e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size ?? ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label: l, children, hint, full }: { label: string; children: ReactNode; hint?: string; full?: boolean }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{l}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone ?? ''}`}>{children}</span>
}

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return null
  return <Badge tone={statusTone(status)}>{label(status)}</Badge>
}

export function Stat({ label: l, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card stat">
      <div className="stat-label">{l}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <div className="search" style={{ minWidth: 220, flex: 1, maxWidth: 380 }}>
      <Search />
      <input className="input" value={value} placeholder={placeholder ?? 'Search…'} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function Spinner() {
  return <div style={{ display: 'grid', placeItems: 'center', padding: 40 }}><div className="spinner" /></div>
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
      <div className="spacer" />
      {children}
    </div>
  )
}

export interface Column<T> { key: string; header: string; render?: (row: T) => ReactNode; num?: boolean; width?: number }

export function DataTable<T = any>({ columns, rows, onRowClick, empty }: {
  columns: Column<T>[]; rows: T[]; onRowClick?: (row: T) => void; empty?: ReactNode
}) {
  if (rows.length === 0) return <Empty>{empty ?? 'Nothing here yet.'}</Empty>
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''} style={c.width ? { width: c.width } : undefined}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={(r as { id?: string }).id ?? i} className={onRowClick ? 'clickable' : ''} onClick={() => onRowClick?.(r)}>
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
      <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
        onClick={async () => { setBusy(true); try { await onConfirm(); onClose() } finally { setBusy(false) } }}>{confirmText ?? 'Confirm'}</button>
    </>}>
      {message}
    </Modal>
  )
}
