import { useMemo, useState } from 'react'
import { BellRing, ChevronLeft, ChevronRight, Plus, Printer, Trash2 } from 'lucide-react'
import { api } from '../../api/client'
import type { AdvanceOrder, Customer } from '../../api/types'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { CustomerPicker } from '../../components/CustomerPicker'
import { useLookup } from '../../components/ResourcePage'
import { DataTable, Field, Modal, PageHead, StatusBadge, Tabs, useLoad } from '../../components/ui'
import { dateTime, label, money, time } from '../../lib/format'
import { printHtml } from '../../lib/hardware'

interface Line { productId?: string; name: string; quantity: number; price: number }

/** Advance orders: custom cakes, breads, catering and seasonal preorders with deposits, calendar and reminders. */
export function PreordersPage() {
  const { toast } = useApp()
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d })
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [editing, setEditing] = useState<Partial<AdvanceOrder> | null>(null)
  const start = new Date(month); start.setDate(1 - start.getDay())
  const end = new Date(start); end.setDate(start.getDate() + 42)
  const { data, reload } = useLoad(() => api.get<AdvanceOrder[]>(`/bakery/advance-orders/calendar?from=${start.toISOString()}&to=${end.toISOString()}`), [month.getTime()])
  const orders = data ?? []

  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d }), [month.getTime()]) // eslint-disable-line
  const today = new Date().toDateString()

  const remindDue = async () => { const r = await api.post('/bakery/advance-orders/remind-due?hours=24'); toast(`${r.sent} reminder(s) sent`, 'success'); reload() }

  return (
    <Page>
      <PageHead title="Advance orders" sub="Custom cakes, bread, catering & seasonal preorders">
        <button className="btn" onClick={remindDue}><BellRing /> Send tomorrow's reminders</button>
        <button className="btn btn-primary" onClick={() => setEditing({ orderKind: 'cake', fulfillment: 'pickup', status: 'confirmed', items: '[]', deposit: 0, total: 0 })}><Plus /> New preorder</button>
      </PageHead>
      <Tabs tabs={[{ id: 'calendar', label: 'Calendar' }, { id: 'list', label: 'List' }]} value={view} onChange={setView} />
      <div className="row mb">
        <button className="btn icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft /></button>
        <h2 style={{ minWidth: 180, textAlign: 'center' }}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <button className="btn icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight /></button>
        <span className="muted">{orders.filter((o) => o.status !== 'cancelled').length} orders · {money(orders.filter((o) => o.status !== 'completed').reduce((s, o) => s + o.balanceDue, 0))} balance outstanding</span>
      </div>
      {view === 'calendar' ? (
        <div className="calendar">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="cal-head">{d}</div>)}
          {days.map((d) => {
            const evs = orders.filter((o) => new Date(o.dueAt).toDateString() === d.toDateString())
            return (
              <div key={d.toISOString()} className={`cal-day ${d.getMonth() !== month.getMonth() ? 'other' : ''} ${d.toDateString() === today ? 'today' : ''}`}
                onDoubleClick={() => { const due = new Date(d); due.setHours(10); setEditing({ orderKind: 'cake', fulfillment: 'pickup', status: 'confirmed', items: '[]', deposit: 0, total: 0, dueAt: due.toISOString() }) }}>
                <div className="cal-num">{d.getDate()}</div>
                {evs.map((o) => (
                  <div key={o.id} className={`cal-ev ${o.status}`} onClick={() => setEditing(o)} title={`${o.customerName} – ${label(o.orderKind)}`}>
                    {time(o.dueAt)} {o.customerName} · {label(o.orderKind)}
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="card">
          <DataTable rows={orders} onRowClick={setEditing} columns={[
            { key: 'dueAt', header: 'Due', render: (o) => dateTime(o.dueAt) }, { key: 'orderNo', header: 'Order', render: (o) => <span className="mono">{o.orderNo}</span> },
            { key: 'customerName', header: 'Customer' }, { key: 'orderKind', header: 'Kind', render: (o) => label(o.orderKind) },
            { key: 'fulfillment', header: 'Fulfilment', render: (o) => label(o.fulfillment) },
            { key: 'productionStatus', header: 'Production', render: (o) => <StatusBadge status={o.productionStatus} /> },
            { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
            { key: 'total', header: 'Total', num: true, render: (o) => money(o.total) }, { key: 'balanceDue', header: 'Balance', num: true, render: (o) => money(o.balanceDue) },
          ]} />
        </div>
      )}
      {editing && <PreorderForm order={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </Page>
  )
}

function PreorderForm({ order, onClose, onSaved }: { order: Partial<AdvanceOrder>; onClose: () => void; onSaved: () => void }) {
  const { toast, settings } = useApp()
  const products = useLookup('products')
  const [o, setO] = useState<Partial<AdvanceOrder>>(order)
  const [lines, setLines] = useState<Line[]>(() => { try { return JSON.parse(order.items ?? '[]') } catch { return [] } })
  const [picking, setPicking] = useState(false)
  const [payMethod, setPayMethod] = useState('cash')
  const set = (k: keyof AdvanceOrder, v: any) => setO((s) => ({ ...s, [k]: v }))
  const linesTotal = lines.reduce((s, l) => s + l.quantity * l.price, 0)
  const total = o.total && o.total > 0 && lines.length === 0 ? o.total : linesTotal

  const save = async () => {
    const body = { ...o, items: JSON.stringify(lines), total, balanceDue: Math.max(0, total - (o.deposit ?? 0)) }
    try {
      if (o.id) await api.put(`/advance-orders/${o.id}`, body)
      else await api.post('/advance-orders', body)
      toast('Preorder saved', 'success'); onSaved()
    } catch (e: any) { toast(e.message, 'error') }
  }
  const action = async (path: string, body: any, msg: string) => {
    try { await api.post(`/bakery/advance-orders/${o.id}/${path}`, body); toast(msg, 'success'); onSaved() } catch (e: any) { toast(e.message, 'error') }
  }
  const printSlip = () => printHtml(`<div class="c big">${settings.business?.name ?? ''}</div><div class="c b">ORDER ${o.orderNo ?? ''}</div><hr/>
    <div><b>${o.customerName}</b> ${o.phone ?? ''}</div><div>Due: ${dateTime(o.dueAt)} (${label(o.fulfillment)})</div>
    ${o.cakeSize ? `<div>Size: ${o.cakeSize}</div>` : ''}${o.cakeFlavor ? `<div>Flavour: ${o.cakeFlavor}</div>` : ''}
    ${o.cakeDesign ? `<div>Design: ${o.cakeDesign}</div>` : ''}${o.cakeMessage ? `<div class="b">Message: “${o.cakeMessage}”</div>` : ''}<hr/>
    ${lines.map((l) => `<div>${l.quantity} × ${l.name} <span style="float:right">${money(l.quantity * l.price)}</span></div>`).join('')}<hr/>
    <div>Total <span style="float:right">${money(total)}</span></div><div>Deposit <span style="float:right">${money(o.deposit)}</span></div>
    <div class="b">Balance <span style="float:right">${money(total - (o.deposit ?? 0))}</span></div>`)

  return (
    <Modal title={o.id ? `Preorder ${o.orderNo}` : 'New preorder'} size="wide" onClose={onClose} footer={<>
      {o.id && <button className="btn" onClick={printSlip}><Printer /> Slip</button>}
      {o.id && o.status !== 'completed' && <button className="btn" onClick={() => action('remind', {}, 'Reminder sent')}><BellRing /> Remind</button>}
      {o.id && o.status !== 'completed' && o.status !== 'ready' && <button className="btn" onClick={() => action('status', { status: 'ready', productionStatus: 'done' }, 'Marked ready – customer notified')}>Mark ready</button>}
      {o.id && o.status !== 'completed' && (
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <select className="input" style={{ width: 120 }} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            {['cash', 'card', 'wallet', 'account'].map((m) => <option key={m} value={m}>{label(m)}</option>)}
          </select>
          <button className="btn" onClick={() => action('complete', { paymentMethod: payMethod }, 'Handed over & paid')}>Collect balance & complete</button>
        </div>
      )}
      <button className="btn btn-primary" onClick={save}>Save</button>
    </>}>
      <div className="form-grid">
        <Field label="Customer *">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" value={o.customerName ?? ''} onChange={(e) => set('customerName', e.target.value)} />
            <button className="btn" onClick={() => setPicking(true)}>Find</button>
          </div>
        </Field>
        <Field label="Phone"><input className="input" value={o.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Kind">
          <select className="input" value={o.orderKind} onChange={(e) => set('orderKind', e.target.value)}>{['cake', 'bread', 'catering', 'seasonal', 'other'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        </Field>
        <Field label="Fulfilment">
          <select className="input" value={o.fulfillment} onChange={(e) => set('fulfillment', e.target.value)}>{['pickup', 'delivery', 'catering'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        </Field>
        <Field label="Due date & time *">
          <input className="input" type="datetime-local" value={o.dueAt ? new Date(new Date(o.dueAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''}
            onChange={(e) => set('dueAt', new Date(e.target.value).toISOString())} />
        </Field>
        {o.fulfillment !== 'pickup' && <Field label="Delivery address"><input className="input" value={o.deliveryAddress ?? ''} onChange={(e) => set('deliveryAddress', e.target.value)} /></Field>}
        {o.orderKind === 'cake' && <>
          <Field label="Cake size"><input className="input" placeholder='8" round, 2 tier…' value={o.cakeSize ?? ''} onChange={(e) => set('cakeSize', e.target.value)} /></Field>
          <Field label="Flavour"><input className="input" value={o.cakeFlavor ?? ''} onChange={(e) => set('cakeFlavor', e.target.value)} /></Field>
          <Field label="Design" full><textarea className="input" value={o.cakeDesign ?? ''} onChange={(e) => set('cakeDesign', e.target.value)} /></Field>
          <Field label="Message on cake" full><input className="input" value={o.cakeMessage ?? ''} onChange={(e) => set('cakeMessage', e.target.value)} /></Field>
        </>}
      </div>
      <h3 className="mt mb">Items</h3>
      <table className="table">
        <thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Total</th><th /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                <select className="input" value={l.productId ?? ''} onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value)
                  setLines(lines.map((x, j) => j === i ? { ...x, productId: p?.id, name: p?.name ?? x.name, price: p?.price ?? x.price } : x))
                }}>
                  <option value="">Custom item…</option>
                  {products.filter((p) => p.isActive && p.productType !== 'ingredient').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                {!l.productId && <input className="input mt" placeholder="Description" value={l.name} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />}
              </td>
              <td className="num"><input className="input" style={{ width: 80 }} type="number" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} /></td>
              <td className="num"><input className="input" style={{ width: 100 }} type="number" step="0.01" value={l.price} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, price: Number(e.target.value) } : x))} /></td>
              <td className="num">{money(l.quantity * l.price)}</td>
              <td><button className="btn btn-ghost icon-btn" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-sm mt" onClick={() => setLines([...lines, { name: '', quantity: 1, price: 0 }])}><Plus /> Add item</button>
      <div className="form-grid mt">
        <Field label="Total">{lines.length ? <div className="bold" style={{ fontSize: 18 }}>{money(total)}</div> :
          <input className="input" type="number" step="0.01" value={o.total ?? 0} onChange={(e) => set('total', Number(e.target.value))} />}</Field>
        <Field label="Deposit paid" hint={`Balance due on pickup: ${money(Math.max(0, total - (o.deposit ?? 0)))}`}>
          <input className="input" type="number" step="0.01" value={o.deposit ?? 0} onChange={(e) => set('deposit', Number(e.target.value))} />
        </Field>
        <Field label="Status">
          <select className="input" value={o.status} onChange={(e) => set('status', e.target.value)}>{['pending', 'confirmed', 'in_production', 'ready', 'completed', 'cancelled'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        </Field>
        <Field label="Production status">
          <select className="input" value={o.productionStatus ?? 'not_started'} onChange={(e) => set('productionStatus', e.target.value)}>{['not_started', 'in_progress', 'decorating', 'done'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        </Field>
        <Field label="Notes" full><textarea className="input" value={o.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
      {picking && <CustomerPicker onClose={() => setPicking(false)} onPick={(c: Customer | null) => {
        if (c) setO((s) => ({ ...s, customerId: c.id, customerName: c.name, phone: c.phone ?? s.phone }))
        setPicking(false)
      }} />}
    </Modal>
  )
}
