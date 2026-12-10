import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, qs, type Paged } from '../api/client'
import { useApp } from '../app/AppContext'
import { dateTime, date, money, label as fmtLabel } from '../lib/format'
import { Badge, Confirm, DataTable, ErrorState, Field, Modal, PageHead, SearchInput, Spinner, StatusBadge, type Column } from './ui'

// ---------------------------------------------------------------------
// Lookup cache (id → label) for foreign keys such as categoryId, supplierId…
// ---------------------------------------------------------------------
const lookupCache = new Map<string, Promise<any[]>>()
export function loadLookup(endpoint: string, refresh = false) {
  if (refresh || !lookupCache.has(endpoint)) lookupCache.set(endpoint, api.get<Paged<any>>(`/${endpoint}?pageSize=1000`).then((r) => r.items))
  return lookupCache.get(endpoint)!
}
export function invalidateLookup(endpoint: string) { lookupCache.delete(endpoint) }

export function useLookup(endpoint?: string) {
  const [items, setItems] = useState<any[]>([])
  useEffect(() => { if (endpoint) loadLookup(endpoint).then(setItems).catch(() => setItems([])) }, [endpoint])
  return items
}

const displayName = (x: any) => x?.name ?? x?.fullName ?? x?.code ?? x?.orderNumber ?? x?.poNumber ?? x?.id

export function LookupName({ endpoint, id }: { endpoint: string; id?: string | null }) {
  const items = useLookup(id ? endpoint : undefined)
  if (!id) return <span className="muted">—</span>
  return <>{displayName(items.find((i) => i.id === id)) ?? '…'}</>
}

// ---------------------------------------------------------------------
// Field definitions
// ---------------------------------------------------------------------
export type FieldType = 'text' | 'number' | 'money' | 'textarea' | 'checkbox' | 'select' | 'lookup' | 'multilookup'
  | 'date' | 'datetime' | 'time' | 'tags' | 'intlist' | 'json' | 'color' | 'password'

export interface FieldDef {
  key: string
  label: string
  type?: FieldType
  options?: (string | { value: string; label: string })[]
  lookup?: string
  required?: boolean
  full?: boolean
  hint?: string
  placeholder?: string
  /** Group heading shown before the first field of each section in forms */
  section?: string
}

export function FormField({ def, value, onChange }: { def: FieldDef; value: any; onChange: (v: any) => void }) {
  const lookupItems = useLookup(def.type === 'lookup' || def.type === 'multilookup' ? def.lookup : undefined)
  const t = def.type ?? 'text'
  let input: ReactNode
  switch (t) {
    case 'textarea':
      input = <textarea className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={def.placeholder} />
      break
    case 'number': case 'money':
      input = <input className="input" type="number" step={t === 'money' ? '0.01' : 'any'} value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} placeholder={def.placeholder} />
      break
    case 'checkbox':
      return (
        <div className={`field ${def.full ? 'full' : ''}`} style={{ justifyContent: 'flex-end' }}>
          <label className="checkbox"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {def.label}</label>
          {def.hint && <span className="hint">{def.hint}</span>}
        </div>
      )
    case 'select':
      input = (
        <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          {!def.required && <option value="">—</option>}
          {def.options?.map((o) => typeof o === 'string'
            ? <option key={o} value={o}>{fmtLabel(o)}</option>
            : <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )
      break
    case 'lookup':
      input = (
        <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {lookupItems.map((o) => <option key={o.id} value={o.id}>{displayName(o)}</option>)}
        </select>
      )
      break
    case 'multilookup': {
      const selected: string[] = value ?? []
      input = (
        <div className="chips" style={{ maxHeight: 140, overflow: 'auto', padding: 4, border: '1px solid var(--border)', borderRadius: 7 }}>
          {lookupItems.map((o) => (
            <button type="button" key={o.id} className={`chip ${selected.includes(o.id) ? 'active' : ''}`}
              onClick={() => onChange(selected.includes(o.id) ? selected.filter((x) => x !== o.id) : [...selected, o.id])}>{displayName(o)}</button>
          ))}
        </div>
      )
      break
    }
    case 'date':
      input = <input className="input" type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value || null)} />
      break
    case 'datetime':
      input = <input className="input" type="datetime-local" value={value ? toLocalInput(value) : ''}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />
      break
    case 'time':
      input = <input className="input" type="time" value={value ? String(value).slice(0, 5) : ''} onChange={(e) => onChange(e.target.value ? `${e.target.value}:00` : null)} />
      break
    case 'tags':
      input = <input className="input" value={(value ?? []).join(', ')} placeholder={def.placeholder ?? 'comma, separated'}
        onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />
      break
    case 'intlist':
      input = <input className="input" value={(value ?? []).join(', ')} placeholder={def.placeholder}
        onChange={(e) => onChange(e.target.value.split(',').map((s) => parseInt(s.trim())).filter((n) => !isNaN(n)))} />
      break
    case 'json':
      input = <textarea className="input mono" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder='{"key":"value"}' />
      break
    case 'color':
      input = <div className="row"><input type="color" value={value ?? '#A47148'} onChange={(e) => onChange(e.target.value)} />
        <input className="input" style={{ flex: 1 }} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></div>
      break
    default:
      input = <input className="input" type={t === 'password' ? 'password' : 'text'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={def.placeholder} />
  }
  return <Field label={def.label + (def.required ? ' *' : '')} hint={def.hint} full={def.full || t === 'textarea' || t === 'multilookup' || t === 'json'}>{input}</Field>
}

function toLocalInput(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function EntityForm({ title, fields, initial, onSubmit, onClose, extra }: {
  title: string; fields: FieldDef[]; initial: any; onSubmit: (v: any) => Promise<void>; onClose: () => void; extra?: ReactNode
}) {
  const [value, setValue] = useState<any>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    const missing = fields.filter((f) => f.required && (value[f.key] === undefined || value[f.key] === null || value[f.key] === ''))
    if (missing.length) { setError(`Required: ${missing.map((m) => m.label).join(', ')}`); return }
    setBusy(true); setError('')
    try { await onSubmit(value); onClose() } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={title} onClose={onClose} size={fields.length > 10 ? 'wide' : undefined}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div className="form-grid">
        {fields.map((f, i) => (
          <Fragment key={f.key}>
            {f.section && f.section !== fields[i - 1]?.section && <div className="form-section">{f.section}</div>}
            <FormField def={f} value={value[f.key]} onChange={(v) => setValue((s: any) => ({ ...s, [f.key]: v }))} />
          </Fragment>
        ))}
      </div>
      {extra}
      {error && <div className="banner danger mt" role="alert">{error}</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Column helpers
// ---------------------------------------------------------------------
export const col = {
  text: (key: string, header: string): Column<any> => ({ key, header }),
  money: (key: string, header: string): Column<any> => ({ key, header, num: true, render: (r) => money(r[key]) }),
  num: (key: string, header: string): Column<any> => ({ key, header, num: true }),
  date: (key: string, header: string): Column<any> => ({ key, header, render: (r) => date(r[key]) }),
  dateTime: (key: string, header: string): Column<any> => ({ key, header, render: (r) => dateTime(r[key]) }),
  bool: (key: string, header: string): Column<any> => ({ key, header, render: (r) => (r[key] ? <Badge tone="success" icon>Yes</Badge> : <span className="muted">No</span>) }),
  status: (key: string, header: string): Column<any> => ({ key, header, render: (r) => <StatusBadge status={r[key]} /> }),
  label: (key: string, header: string): Column<any> => ({ key, header, render: (r) => fmtLabel(r[key]) }),
  lookup: (key: string, header: string, endpoint: string): Column<any> => ({ key, header, render: (r) => <LookupName endpoint={endpoint} id={r[key]} /> }),
  percent: (key: string, header: string): Column<any> => ({ key, header, num: true, render: (r) => `${(Number(r[key]) * 100).toFixed(2)}%` }),
}

// ---------------------------------------------------------------------
// Generic CRUD page
// ---------------------------------------------------------------------
export interface ResourceConfig {
  title: string
  sub?: string
  endpoint: string
  columns: Column<any>[]
  fields?: FieldDef[]
  defaults?: Record<string, any>
  filters?: Record<string, string | undefined>
  sort?: string
  permission?: string
  readOnly?: boolean
  noDelete?: boolean
  onRowClick?: (row: any) => void
  rowActions?: (row: any, reload: () => void) => ReactNode
  headerActions?: (reload: () => void) => ReactNode
  embedded?: boolean
  transform?: (v: any) => any
}

export function ResourcePage(cfg: ResourceConfig) {
  const { can, toast } = useApp()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Paged<any> | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editing, setEditing] = useState<any | null>(null)
  const [deleting, setDeleting] = useState<any | null>(null)
  const [tick, setTick] = useState(0)
  const reload = () => { invalidateLookup(cfg.endpoint); setTick((t) => t + 1) }
  const writable = !cfg.readOnly && !!cfg.fields && (!cfg.permission || can(cfg.permission))
  const pageSize = 50
  const filterKey = JSON.stringify(cfg.filters ?? {})

  useEffect(() => {
    let alive = true
    setLoading(true)
    const t = setTimeout(() => {
      api.get<Paged<any>>(`/${cfg.endpoint}${qs({ search, page, pageSize, sort: cfg.sort, ...(cfg.filters ?? {}) })}`)
        .then((d) => { if (alive) { setData(d); setLoadError(null) } })
        .catch((e) => alive && setLoadError(e.message))
        .finally(() => alive && setLoading(false))
    }, search ? 250 : 0)
    return () => { alive = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.endpoint, search, page, tick, filterKey])

  const columns = useMemo(() => {
    if (!writable && !cfg.rowActions) return cfg.columns
    return [...cfg.columns, {
      key: '_actions', header: '', width: 110, render: (row: any) => (
        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
          {cfg.rowActions?.(row, reload)}
          {writable && <button className="btn btn-ghost btn-sm icon-btn" title="Edit" aria-label={`Edit ${displayName(row)}`} onClick={() => setEditing(row)}><Pencil /></button>}
          {writable && !cfg.noDelete && <button className="btn btn-ghost btn-sm icon-btn" title="Delete" aria-label={`Delete ${displayName(row)}`} style={{ color: 'var(--danger)' }} onClick={() => setDeleting(row)}><Trash2 /></button>}
        </div>
      ),
    }]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.columns, writable])

  const save = async (v: any) => {
    const body = cfg.transform ? cfg.transform(v) : v
    if (v.id) await api.put(`/${cfg.endpoint}/${v.id}`, body)
    else await api.post(`/${cfg.endpoint}`, body)
    toast('Saved', 'success')
    reload()
  }

  const body = (
    <>
      <div className="row mb">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} />
        <div style={{ flex: 1 }} />
        {cfg.headerActions?.(reload)}
        {writable && <button className="btn btn-primary" onClick={() => setEditing({ ...(cfg.defaults ?? {}) })}><Plus /> New</button>}
      </div>
      <div className="card">
        {loadError && !data ? <ErrorState message={loadError} onRetry={reload} />
          : loading && !data ? <Spinner label={`Loading ${cfg.title.toLowerCase()}…`} />
          : <DataTable columns={columns} rows={data?.items ?? []} onRowClick={cfg.onRowClick ?? (writable ? setEditing : undefined)}
              emptyTitle={search ? 'No matches' : `No ${cfg.title.toLowerCase()} yet`}
              empty={search ? `Nothing matches “${search}”. Try a different search.` : writable ? 'Use the New button to add the first one.' : undefined} />}
      </div>
      {data && data.total > pageSize && (
        <div className="row mt" style={{ justifyContent: 'flex-end' }}>
          <span className="muted small">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, data.total)} of {data.total}</span>
          <button className="btn btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="btn btn-sm" disabled={page * pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
      {editing && cfg.fields && (
        <EntityForm title={`${editing.id ? 'Edit' : 'New'} ${cfg.title.replace(/s$/, '').toLowerCase()}`} fields={cfg.fields}
          initial={editing} onSubmit={save} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <Confirm title="Delete" danger confirmText="Delete" message={<>Delete <b>{displayName(deleting)}</b>? Items with history are deactivated instead of erased.</>}
          onClose={() => setDeleting(null)}
          onConfirm={async () => { await api.del(`/${cfg.endpoint}/${deleting.id}`); toast('Deleted', 'success'); reload() }} />
      )}
    </>
  )
  if (cfg.embedded) return body
  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub} />
      {body}
    </>
  )
}
