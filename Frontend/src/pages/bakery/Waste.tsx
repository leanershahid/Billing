import { useState } from 'react'
import { Percent, Printer, Tag, Trash2 } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, useLookup } from '../../components/ResourcePage'
import { Field, Modal, PageHead, Tabs } from '../../components/ui'
import { date, label, money } from '../../lib/format'
import { printHtml } from '../../lib/hardware'

const WASTE_TYPES = ['waste', 'spoilage', 'sample', 'production_loss', 'expired', 'staff_meal']

/** Waste / spoilage / samples, product & shelf labels, and end-of-day markdowns. */
export function WastePage() {
  const [tab, setTab] = useState<'waste' | 'labels' | 'eod'>('waste')
  const [tick, setTick] = useState(0)
  const [recording, setRecording] = useState(false)
  return (
    <Page>
      <PageHead title="Waste, labels & markdowns" sub="Track waste and samples, print product/shelf labels, discount what's left at closing">
        {tab === 'waste' && <button className="btn btn-primary" onClick={() => setRecording(true)}><Trash2 /> Record waste</button>}
      </PageHead>
      <Tabs tabs={[{ id: 'waste', label: 'Waste log' }, { id: 'labels', label: 'Labels' }, { id: 'eod', label: 'End-of-day discount' }]} value={tab} onChange={setTab} />
      {tab === 'waste' && (
        <ResourcePage key={tick} embedded readOnly title="Waste" endpoint="waste-records" columns={[
          col.dateTime('createdAt', 'When'), col.lookup('productId', 'Product', 'products'), col.num('quantity', 'Qty'), col.label('wasteType', 'Type'),
          col.text('reason', 'Reason'), col.money('totalCost', 'Cost'), col.lookup('userId', 'By', 'users'),
        ]} />
      )}
      {tab === 'labels' && <Labels />}
      {tab === 'eod' && <EndOfDay />}
      {recording && <WasteModal onClose={() => setRecording(false)} onSaved={() => { setRecording(false); setTick((t) => t + 1) }} />}
    </Page>
  )
}

function WasteModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { toast, branchId } = useApp()
  const products = useLookup('products')
  const [f, setF] = useState({ productId: '', quantity: '', wasteType: 'waste', reason: '' })
  const save = async () => {
    try { await api.post('/bakery/waste', { ...f, quantity: Number(f.quantity), branchId }); toast('Waste recorded & stock adjusted', 'success'); onSaved() }
    catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Modal title="Record waste" onClose={onClose} footer={<button className="btn btn-primary" disabled={!f.productId || !Number(f.quantity)} onClick={save}>Save</button>}>
      <div className="form-grid">
        <Field label="Product" full>
          <select className="input" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}>
            <option value="">Choose…</option>{products.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Quantity"><input className="input" type="number" step="0.001" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Field label="Type"><select className="input" value={f.wasteType} onChange={(e) => setF({ ...f, wasteType: e.target.value })}>{WASTE_TYPES.map((w) => <option key={w} value={w}>{label(w)}</option>)}</select></Field>
        <Field label="Reason" full><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

function Labels() {
  const products = useLookup('products')
  const { settings } = useApp()
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [kind, setKind] = useState<'product' | 'shelf' | 'barcode'>('product')
  const [search, setSearch] = useState('')
  const print = async () => {
    const ids = Object.keys(selected).filter((k) => selected[k] > 0)
    const data = await api.post<any[]>('/bakery/labels', ids)
    const html = data.flatMap((p) => Array.from({ length: selected[p.id] }, () => {
      if (kind === 'shelf') return `<div class="label"><div class="n">${p.name}</div><div class="p">${money(p.price)}${p.unit === 'kg' ? '/kg' : ''}</div>
        ${p.memberPrice ? `<div class="b">Members ${money(p.memberPrice)}</div>` : ''}<div class="s">${p.sku ?? ''} ${p.barcode ?? ''}</div></div>`
      if (kind === 'barcode') return `<div class="label c"><div class="n">${p.name}</div><div class="barcode">*${p.barcode ?? p.sku ?? ''}*</div><div class="s mono">${p.barcode ?? p.sku ?? ''}</div><div class="b">${money(p.price)}</div></div>`
      return `<div class="label"><div class="n">${p.name}</div><div class="s">${settings.business?.name ?? ''}</div>
        ${p.ingredientsText ? `<div class="s"><b>Ingredients:</b> ${p.ingredientsText}</div>` : ''}${p.allergens ? `<div class="s"><b>Allergens: ${p.allergens}</b></div>` : ''}
        <div class="s">Packed ${date(p.packedOn)}${p.bestBefore ? ` · Best before <b>${date(p.bestBefore)}</b>` : ''}</div><div class="p">${money(p.price)}</div></div>`
    })).join('')
    printHtml(html, { width: '58mm', title: 'Labels' })
  }
  const list = products.filter((p) => p.isActive && p.productType !== 'ingredient' && (!search || p.name.toLowerCase().includes(search.toLowerCase())))
  return (
    <div className="stack">
      <div className="row">
        <div className="chips">
          {(['product', 'shelf', 'barcode'] as const).map((k) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'product' ? 'Product label (ingredients, allergens, dates)' : k === 'shelf' ? 'Shelf / price label' : 'Barcode label'}</button>)}
        </div>
        <input className="input" style={{ width: 220 }} placeholder="Filter products" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div style={{ flex: 1 }} />
        <button className="btn btn-primary" disabled={!Object.values(selected).some((v) => v > 0)} onClick={print}><Printer /> Print labels</button>
      </div>
      <div className="card">
        <table className="table">
          <thead><tr><th>Product</th><th>Barcode / PLU</th><th>Allergens</th><th className="num">Price</th><th className="num">Copies</th></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id}><td>{p.name}</td><td className="mono">{p.barcode ?? p.pluCode ?? p.sku}</td><td>{p.allergens}</td><td className="num">{money(p.price)}</td>
              <td className="num"><input className="input" style={{ width: 80 }} type="number" min={0} value={selected[p.id] ?? ''} onChange={(e) => setSelected({ ...selected, [p.id]: Number(e.target.value) })} /></td></tr>))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function EndOfDay() {
  const { toast, settings } = useApp()
  const categories = useLookup('categories')
  const [percent, setPercent] = useState(String(settings.pos?.endOfDayDiscountPercent ?? 30))
  const [hours, setHours] = useState('3')
  const [cats, setCats] = useState<string[]>([])
  const apply = async () => {
    try {
      const p = await api.post('/bakery/end-of-day-discount', { percent: Number(percent), hoursValid: Number(hours), categoryIds: cats.length ? cats : undefined })
      toast(`${p.name} active until ${new Date(p.endAt).toLocaleTimeString()}`, 'success')
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <div className="card card-pad stack" style={{ maxWidth: 640 }}>
      <p className="muted">Creates a time-limited promotion on fresh (prepared) products that still have stock, or on the categories you choose. The POS applies it automatically.</p>
      <div className="form-grid">
        <Field label="Discount %"><input className="input" type="number" value={percent} onChange={(e) => setPercent(e.target.value)} /></Field>
        <Field label="Valid for (hours)"><input className="input" type="number" value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
      </div>
      <Field label="Limit to categories (optional)">
        <div className="chips">{categories.map((c) => <button key={c.id} className={`chip ${cats.includes(c.id) ? 'active' : ''}`} onClick={() => setCats(cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id])}>{c.name}</button>)}</div>
      </Field>
      <div><button className="btn btn-primary" onClick={apply}><Percent /> Start markdown</button> <Tag size={14} className="muted" /></div>
    </div>
  )
}
