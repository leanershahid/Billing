import { useEffect, useState } from 'react'
import { ArrowLeftRight, ClipboardCheck, Download, SlidersHorizontal } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, useLookup } from '../../components/ResourcePage'
import { Badge, DataTable, Field, Modal, PageHead, SearchInput, Stat, StatusBadge, Tabs, useLoad } from '../../components/ui'
import { downloadText, toCsv } from '../../lib/csv'
import { date, label, money, num } from '../../lib/format'

type Tab = 'stock' | 'movements' | 'batches' | 'transfers' | 'counts' | 'locations'

export function InventoryPage() {
  const [tab, setTab] = useState<Tab>('stock')
  return (
    <Page>
      <PageHead title="Inventory" sub="Stock by location, adjustments, transfers, cycle counts, batches & expiry" />
      <Tabs tabs={[{ id: 'stock', label: 'Stock on hand' }, { id: 'movements', label: 'Movements' }, { id: 'batches', label: 'Batches & expiry' },
        { id: 'transfers', label: 'Transfers' }, { id: 'counts', label: 'Counts & stocktakes' }, { id: 'locations', label: 'Storage areas' }]} value={tab} onChange={setTab} />
      {tab === 'stock' && <StockTab />}
      {tab === 'movements' && (
        <ResourcePage embedded readOnly title="Movements" endpoint="stock-movements" columns={[
          col.dateTime('createdAt', 'When'), col.lookup('productId', 'Product', 'products'), col.label('movementType', 'Type'),
          { key: 'quantity', header: 'Qty', num: true, render: (m: any) => <span style={{ color: m.quantity < 0 ? 'var(--danger)' : 'var(--success)', fontWeight: 600 }}>{m.quantity > 0 ? '+' : ''}{num(m.quantity, 3)}</span> },
          col.money('unitCost', 'Unit cost'), col.text('reference', 'Reference'), col.text('reason', 'Reason'), col.lookup('branchId', 'Location', 'branches'),
        ]} />
      )}
      {tab === 'batches' && <BatchesTab />}
      {tab === 'transfers' && <TransfersTab />}
      {tab === 'counts' && <CountsTab />}
      {tab === 'locations' && (
        <ResourcePage embedded title="Storage areas" endpoint="storage-locations" permission="inventory.manage"
          columns={[col.text('name', 'Name'), col.label('locationType', 'Type'), col.lookup('branchId', 'Branch', 'branches')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'branchId', label: 'Branch', type: 'lookup', lookup: 'branches', required: true },
            { key: 'locationType', label: 'Type', type: 'select', options: ['shelf', 'cold_room', 'freezer', 'back_store', 'display'] }]} />
      )}
    </Page>
  )
}

function StockTab() {
  const { branchId, can } = useApp()
  const categories = useLookup('categories')
  const [search, setSearch] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [cat, setCat] = useState('')
  const [adjust, setAdjust] = useState<any | null>(null)
  const { data, reload } = useLoad(() => api.get(`/inventory/stock?branchId=${branchId ?? ''}&lowOnly=${lowOnly}${cat ? `&categoryId=${cat}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`), [branchId, lowOnly, cat, search])
  const { data: valuation } = useLoad(() => (can('reports.view') ? api.get(`/inventory/valuation?branchId=${branchId ?? ''}`) : Promise.resolve(null)), [branchId])
  const rows = data?.items ?? []
  return (
    <div className="stack">
      <div className="grid grid-4">
        <Stat label="Stock value (cost)" value={money(data?.totalValue)} />
        <Stat label="Retail value" value={valuation ? money(valuation.totalRetail) : '—'} />
        <Stat label="Below reorder level" value={data?.lowCount ?? 0} />
        <Stat label="Items tracked" value={rows.length} />
      </div>
      <div className="row">
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, SKU or barcode" />
        <select className="input" style={{ width: 180 }} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="checkbox"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={() => downloadText('stock.csv', toCsv(['Product', 'SKU', 'Type', 'Qty', 'Cost', 'Value', 'Reorder level'], rows.map((r: any) => [r.name, r.sku, r.productType, r.quantity, r.cost, r.value, r.reorderLevel])))}><Download /> Export</button>
      </div>
      <div className="card">
        <DataTable rows={rows} columns={[
          { key: 'name', header: 'Product', render: (r: any) => <><b>{r.name}</b> <span className="muted small">{r.sku}</span></> },
          { key: 'productType', header: 'Type', render: (r: any) => label(r.productType) },
          { key: 'quantity', header: 'On hand', num: true, render: (r: any) => <span style={{ fontWeight: 650, color: r.low ? 'var(--danger)' : undefined }}>{num(r.quantity, 3)}</span> },
          { key: 'reorderLevel', header: 'Reorder at', num: true },
          { key: 'cost', header: 'Unit cost', num: true, render: (r: any) => money(r.cost) },
          { key: 'value', header: 'Value', num: true, render: (r: any) => money(r.value) },
          { key: 'nextExpiry', header: 'Next expiry', render: (r: any) => r.nextExpiry ? date(r.nextExpiry) : '' },
          { key: 'status', header: 'Status', render: (r: any) => r.low ? <Badge tone="danger" icon>Reorder</Badge> : <Badge tone="success" icon>OK</Badge> },
          { key: 'act', header: '', render: (r: any) => can('inventory.manage') && <button className="btn btn-sm" onClick={() => setAdjust(r)}><SlidersHorizontal /> Adjust</button> },
        ]} />
      </div>
      {adjust && <AdjustModal row={adjust} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); reload() }} />}
    </div>
  )
}

function AdjustModal({ row, onClose, onDone }: { row: any; onClose: () => void; onDone: () => void }) {
  const { toast, branchId } = useApp()
  const [mode, setMode] = useState<'delta' | 'set'>('delta')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [type, setType] = useState('adjustment')
  const [batchNo, setBatchNo] = useState('')
  const [expiry, setExpiry] = useState('')
  const save = async () => {
    try {
      await api.post('/inventory/adjust', {
        productId: row.id, branchId, reason, type, batchNo: batchNo || undefined, expiryDate: expiry || undefined,
        delta: mode === 'delta' ? Number(value) : undefined, newQuantity: mode === 'set' ? Number(value) : undefined,
      })
      toast('Stock updated', 'success'); onDone()
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Modal title={`Adjust ${row.name}`} onClose={onClose} footer={<button className="btn btn-primary" disabled={value === '' || !reason} onClick={save}>Save</button>}>
      <div className="stack">
        <div className="muted">Currently {num(row.quantity, 3)} on hand</div>
        <div className="chips">
          <button className={`chip ${mode === 'delta' ? 'active' : ''}`} onClick={() => setMode('delta')}>Add / remove</button>
          <button className={`chip ${mode === 'set' ? 'active' : ''}`} onClick={() => setMode('set')}>Set quantity</button>
        </div>
        <div className="form-grid">
          <Field label={mode === 'delta' ? 'Change (+/−)' : 'New quantity'}><input className="input" type="number" step="any" autoFocus value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field label="Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              {['adjustment', 'purchase', 'waste', 'return', 'production'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </select>
          </Field>
          <Field label="Reason *" full><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Received without PO, breakage, found in back store…" /></Field>
          <Field label="Batch / lot (optional)"><input className="input" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} /></Field>
          <Field label="Expiry date (optional)"><input className="input" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  )
}

function BatchesTab() {
  const { branchId } = useApp()
  const [days, setDays] = useState(14)
  const { data } = useLoad(() => api.get<any[]>(`/inventory/expiring?days=${days}&branchId=${branchId ?? ''}`), [days, branchId])
  const today = Date.now()
  return (
    <div className="stack">
      <div className="row"><span>Expiring within</span>
        <select className="input" style={{ width: 120 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[3, 7, 14, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select>
      </div>
      <div className="card">
        <DataTable rows={data ?? []} empty="No batches expiring in this window." columns={[
          { key: 'productName', header: 'Product' }, { key: 'batchNo', header: 'Batch' }, { key: 'lotNo', header: 'Lot' },
          { key: 'expiryDate', header: 'Expiry', render: (b: any) => {
            const d = Math.ceil((new Date(b.expiryDate).getTime() - today) / 86400000)
            return <>{date(b.expiryDate)} <Badge tone={d < 0 ? 'danger' : d <= 3 ? 'warning' : 'neutral'}>{d < 0 ? 'expired' : `${d}d`}</Badge></>
          } },
          { key: 'quantity', header: 'Qty', num: true, render: (b: any) => num(b.quantity, 3) },
          { key: 'value', header: 'Value', num: true, render: (b: any) => money(b.quantity * b.cost) },
        ]} />
      </div>
    </div>
  )
}

function TransfersTab() {
  const { toast, branches } = useApp()
  const products = useLookup('products')
  const [creating, setCreating] = useState(false)
  const [from, setFrom] = useState(branches[0]?.id ?? '')
  const [to, setTo] = useState(branches[1]?.id ?? '')
  const [lines, setLines] = useState<{ productId: string; quantity: number }[]>([{ productId: '', quantity: 1 }])
  const [tick, setTick] = useState(0)
  const save = async () => {
    try {
      await api.post('/inventory/transfers', { fromBranchId: from, toBranchId: to, items: lines.filter((l) => l.productId && l.quantity > 0), complete: true })
      toast('Transfer completed', 'success'); setCreating(false); setTick((t) => t + 1)
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <>
      <ResourcePage key={tick} embedded readOnly title="Transfers" endpoint="stock-transfers"
        headerActions={() => <button className="btn btn-primary" disabled={branches.length < 2} title={branches.length < 2 ? 'Add a second branch/location first' : ''} onClick={() => setCreating(true)}><ArrowLeftRight /> New transfer</button>}
        columns={[{ key: 'transferNo', header: 'Transfer', render: (t: any) => <span className="mono">{t.transferNo}</span> }, col.dateTime('createdAt', 'Created'),
          col.lookup('fromBranchId', 'From', 'branches'), col.lookup('toBranchId', 'To', 'branches'), col.status('status', 'Status'), col.text('notes', 'Notes')]} />
      {creating && (
        <Modal title="Transfer stock between locations" size="wide" onClose={() => setCreating(false)} footer={<button className="btn btn-primary" disabled={!from || !to || from === to} onClick={save}>Transfer</button>}>
          <div className="form-grid mb">
            <Field label="From"><select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            <Field label="To"><select className="input" value={to} onChange={(e) => setTo(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          </div>
          {lines.map((l, i) => (
            <div className="row mb" key={i} style={{ flexWrap: 'nowrap' }}>
              <select className="input" value={l.productId} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, productId: e.target.value } : x))}>
                <option value="">Product…</option>{products.filter((p) => ['stocked', 'ingredient', 'prepared'].includes(p.productType)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input className="input" style={{ width: 110 }} type="number" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} />
            </div>
          ))}
          <button className="btn btn-sm" onClick={() => setLines([...lines, { productId: '', quantity: 1 }])}>Add line</button>
        </Modal>
      )}
    </>
  )
}

function CountsTab() {
  const { toast, branchId } = useApp()
  const categories = useLookup('categories')
  const [starting, setStarting] = useState(false)
  const [countType, setCountType] = useState('cycle')
  const [cat, setCat] = useState('')
  const [open, setOpen] = useState<any | null>(null)
  const [tick, setTick] = useState(0)
  const start = async () => {
    try {
      const c = await api.post('/inventory/counts', { branchId, countType, categoryId: cat || null })
      setStarting(false); setOpen(c); setTick((t) => t + 1)
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <>
      <ResourcePage key={tick} embedded readOnly title="Counts" endpoint="stock-counts" onRowClick={setOpen}
        headerActions={() => <button className="btn btn-primary" onClick={() => setStarting(true)}><ClipboardCheck /> Start count</button>}
        columns={[{ key: 'countNo', header: 'Count', render: (c: any) => <span className="mono">{c.countNo}</span> }, col.dateTime('createdAt', 'Started'),
          col.label('countType', 'Type'), col.status('status', 'Status'), col.dateTime('completedAt', 'Completed')]} />
      {starting && (
        <Modal title="Start stock count" onClose={() => setStarting(false)} footer={<button className="btn btn-primary" onClick={start}>Start</button>}>
          <div className="form-grid">
            <Field label="Type"><select className="input" value={countType} onChange={(e) => setCountType(e.target.value)}><option value="cycle">Cycle count</option><option value="full">Full stocktake</option></select></Field>
            <Field label="Category (cycle count)"><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          </div>
        </Modal>
      )}
      {open && <CountSheet count={open} onClose={() => { setOpen(null); setTick((t) => t + 1) }} />}
    </>
  )
}

function CountSheet({ count, onClose }: { count: any; onClose: () => void }) {
  const { toast } = useApp()
  const products = useLookup('products')
  const [items, setItems] = useState<any[]>([])
  const [scan, setScan] = useState('')
  useEffect(() => { api.get(`/stock-count-items?countId=${count.id}&pageSize=1000`).then((r) => setItems(r.items)) }, [count.id])
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? '…'
  const setQty = (id: string, v: string) => setItems(items.map((i) => i.id === id ? { ...i, countedQty: v === '' ? null : Number(v) } : i))
  const saveCounts = () => api.put(`/inventory/counts/${count.id}/items`, items.map((i) => ({ itemId: i.id, countedQty: i.countedQty })))
  const onScan = () => {
    const p = products.find((x) => x.barcode === scan || x.sku === scan)
    const item = p && items.find((i) => i.productId === p.id)
    if (item) { setQty(item.id, String((item.countedQty ?? 0) + 1)); setScan('') } else toast('Not in this count', 'error')
  }
  const complete = async () => {
    try { await saveCounts(); const r = await api.post(`/inventory/counts/${count.id}/complete`); toast(`Count posted. Variance value ${money(r.varianceValue)}`, 'success'); onClose() }
    catch (e: any) { toast(e.message, 'error') }
  }
  const editable = count.status === 'in_progress'
  return (
    <Modal title={<>{count.countNo} <StatusBadge status={count.status} /></>} size="wide" onClose={onClose} footer={editable && <>
      <button className="btn" onClick={async () => { await saveCounts(); toast('Progress saved', 'success') }}>Save progress</button>
      <button className="btn btn-primary" onClick={complete}>Post variances</button>
    </>}>
      {editable && <div className="row mb"><input className="input mono" placeholder="Scan barcode to count +1" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onScan()} /></div>}
      <table className="table">
        <thead><tr><th>Product</th><th className="num">Expected</th><th className="num">Counted</th><th className="num">Variance</th></tr></thead>
        <tbody>{items.map((i) => (
          <tr key={i.id}><td>{name(i.productId)}</td><td className="num">{num(i.expectedQty, 3)}</td>
            <td className="num">{editable ? <input className="input" style={{ width: 100 }} type="number" value={i.countedQty ?? ''} onChange={(e) => setQty(i.id, e.target.value)} /> : num(i.countedQty, 3)}</td>
            <td className="num">{i.countedQty != null && <span style={{ color: i.countedQty - i.expectedQty < 0 ? 'var(--danger)' : 'var(--success)' }}>{num(i.countedQty - i.expectedQty, 3)}</span>}</td></tr>))}
        </tbody>
      </table>
    </Modal>
  )
}
