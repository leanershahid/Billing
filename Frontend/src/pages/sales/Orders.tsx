import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Printer, RotateCcw, ScanLine, Undo2 } from 'lucide-react'
import { api } from '../../api/client'
import type { OrderDetail } from '../../api/types'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { Badge, Field, Modal, PageHead, StatusBadge, Tabs } from '../../components/ui'
import { dateTime, label, money } from '../../lib/format'
import { printHtml } from '../../lib/hardware'
import { receiptHtml } from '../../lib/receipt'

export function OrdersPage() {
  const { toast } = useApp()
  const [tab, setTab] = useState<'orders' | 'returns' | 'credit'>('orders')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [lookup, setLookup] = useState('')
  const [detail, setDetail] = useState<OrderDetail | null>(null)

  const openOrder = async (id: string) => setDetail(await api.get(`/pos/orders/${id}`))
  const findReceipt = async () => {
    try { setDetail(await api.get(`/pos/receipt/${encodeURIComponent(lookup.trim())}`)) } catch (e: any) { toast(e.message, 'error') }
  }

  return (
    <Page>
      <PageHead title="Orders & returns" sub="Sales history, receipt lookup, refunds, exchanges and credit notes">
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="input mono" style={{ width: 230 }} placeholder="Scan / type receipt number" value={lookup}
            onChange={(e) => setLookup(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && findReceipt()} />
          <button className="btn" onClick={findReceipt}><ScanLine /> Find receipt</button>
        </div>
      </PageHead>
      <Tabs tabs={[{ id: 'orders', label: 'Orders' }, { id: 'returns', label: 'Returns' }, { id: 'credit', label: 'Credit notes' }]} value={tab} onChange={setTab} />
      {tab === 'orders' && (
        <>
          <div className="row mb">
            <select className="input" style={{ width: 180 }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['completed', 'open', 'held', 'pending', 'voided', 'refunded', 'partially_refunded'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
            <input className="input" style={{ width: 160 }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span className="muted">to</span>
            <input className="input" style={{ width: 160 }} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <ResourcePage embedded readOnly title="Orders" endpoint="orders"
            filters={{ status: status || undefined, createdAtFrom: from || undefined, createdAtTo: to ? `${to}T23:59:59` : undefined }}
            onRowClick={(o) => openOrder(o.id)}
            columns={[
              { key: 'orderNumber', header: 'Order', render: (o: any) => <span className="mono">{o.orderNumber}</span> },
              col.dateTime('createdAt', 'Date'), col.label('orderType', 'Type'), col.label('channel', 'Channel'),
              { key: 'customerName', header: 'Customer', render: (o: any) => o.customerName ?? '' },
              col.lookup('userId', 'Staff', 'users'), col.status('status', 'Status'), col.money('total', 'Total'),
            ]} />
        </>
      )}
      {tab === 'returns' && (
        <ResourcePage embedded readOnly title="Returns" endpoint="sale-returns" columns={[
          { key: 'returnNo', header: 'Return', render: (r: any) => <span className="mono">{r.returnNo}</span> }, col.dateTime('createdAt', 'Date'),
          col.label('returnType', 'Type'), col.text('reason', 'Reason'), col.label('refundMethod', 'Refund via'), col.bool('restock', 'Restocked'), col.money('total', 'Amount'),
        ]} onRowClick={(r) => openOrder(r.originalOrderId)} />
      )}
      {tab === 'credit' && (
        <ResourcePage embedded readOnly title="Credit notes" endpoint="credit-notes" columns={[
          { key: 'creditNoteNo', header: 'Credit note', render: (r: any) => <span className="mono">{r.creditNoteNo}</span> }, col.dateTime('createdAt', 'Issued'),
          col.lookup('customerId', 'Customer', 'customers'), col.money('amount', 'Amount'), col.money('balance', 'Balance'), col.status('status', 'Status'),
        ]} />
      )}
      {detail && <OrderModal detail={detail} onClose={() => setDetail(null)} onChanged={() => openOrder(detail.order.id)} />}
    </Page>
  )
}

export function OrderModal({ detail, onClose, onChanged }: { detail: OrderDetail; onClose: () => void; onChanged: () => void }) {
  const { settings, can } = useApp()
  const navigate = useNavigate()
  const [returning, setReturning] = useState(false)
  const o = detail.order
  const canReturn = ['completed', 'partially_refunded'].includes(o.status)
  return (
    <Modal title={<>{o.orderNumber} <StatusBadge status={o.status} /></>} size="wide" onClose={onClose} footer={<>
      <button className="btn" onClick={() => printHtml(receiptHtml(detail, settings, { copy: 'REPRINT' }))}><Printer /> Reprint</button>
      <button className="btn" onClick={() => printHtml(receiptHtml(detail, settings, { copy: 'TAX INVOICE' }), { width: '72mm' })}>Invoice</button>
      {['open', 'held', 'pending'].includes(o.status) && <button className="btn btn-primary" onClick={() => navigate(`/pos?order=${o.id}`)}>Open in POS</button>}
      {o.status === 'completed' && can('pos.refund') && <button className="btn" onClick={async () => { await api.post(`/pos/orders/${o.id}/reopen`); onChanged() }}><RotateCcw /> Reopen</button>}
      {canReturn && <button className="btn btn-primary" onClick={() => setReturning(true)}><Undo2 /> Return / exchange</button>}
    </>}>
      <div className="grid grid-4 mb">
        <div><div className="muted small">Date</div>{dateTime(o.createdAt)}</div>
        <div><div className="muted small">Type</div>{label(o.orderType)} · {label(o.channel)}</div>
        <div><div className="muted small">Customer</div>{o.customerName ?? '—'}</div>
        <div><div className="muted small">Loyalty</div>+{o.loyaltyEarned} / −{o.loyaltyRedeemed} pts</div>
      </div>
      <table className="table">
        <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Discount</th><th className="num">Tax</th><th className="num">Total</th></tr></thead>
        <tbody>{detail.items.map((i) => (
          <tr key={i.id} style={i.isVoid ? { opacity: .5, textDecoration: 'line-through' } : undefined}>
            <td>{i.name}{i.returnedQty > 0 && <Badge tone="danger">returned {i.returnedQty}</Badge>}
              {i.modifiers && <div className="muted small">{JSON.parse(i.modifiers).map((m: any) => m.name).join(', ')}</div>}</td>
            <td className="num">{i.quantity}</td><td className="num">{money(i.unitPrice)}</td><td className="num">{i.discount ? `−${money(i.discount)}` : ''}</td>
            <td className="num">{money(i.taxAmount)}</td><td className="num">{money(i.lineTotal - i.discount)}</td>
          </tr>))}
        </tbody>
      </table>
      <div className="grid grid-2 mt">
        <div className="card">
          <div className="card-head"><h3>Payments</h3></div>
          {detail.payments.map((p) => (
            <div key={p.id} className="row between" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)' }}>
              <span>{label(p.method)} {p.reference && <span className="muted mono small">{p.reference}</span>} {p.status !== 'captured' && <StatusBadge status={p.status} />}</span>
              <span className="bold">{money(p.amount)}</span>
            </div>
          ))}
        </div>
        <div className="totals card">
          <div className="line"><span>Subtotal</span><span>{money(o.subtotal)}</span></div>
          <div className="line"><span>Discounts</span><span>−{money(o.discountTotal)}</span></div>
          <div className="line"><span>Tax</span><span>{money(o.taxTotal)}</span></div>
          {o.serviceCharge > 0 && <div className="line"><span>Service</span><span>{money(o.serviceCharge)}</span></div>}
          {o.tip > 0 && <div className="line"><span>Tip</span><span>{money(o.tip)}</span></div>}
          <div className="grand"><span>Total</span><span>{money(o.total)}</span></div>
          {o.balanceDue > 0 && <div className="line"><span>Balance due</span><span>{money(o.balanceDue)}</span></div>}
        </div>
      </div>
      {returning && <ReturnModal detail={detail} onClose={() => setReturning(false)} onDone={() => { setReturning(false); onChanged() }} />}
    </Modal>
  )
}

function ReturnModal({ detail, onClose, onDone }: { detail: OrderDetail; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp()
  const navigate = useNavigate()
  const [qty, setQty] = useState<Record<string, number>>({})
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState(detail.payments.find((p) => p.amount > 0)?.method === 'card' ? 'card' : 'cash')
  const [restock, setRestock] = useState(true)
  const [exchange, setExchange] = useState(false)
  const items = detail.items.filter((i) => !i.isVoid && i.quantity - i.returnedQty > 0)
  const amount = items.reduce((s, i) => s + ((i.lineTotal - i.discount + (i.taxRate > 0 ? i.taxAmount : 0)) / i.quantity) * (qty[i.id] ?? 0), 0)

  const submit = async () => {
    try {
      const res = await api.post('/returns', {
        originalOrderId: detail.order.id, reason, restock, returnType: exchange ? 'exchange' : 'refund',
        refundMethod: exchange ? 'credit_note' : method,
        items: Object.entries(qty).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })),
      })
      if (exchange && res.issued?.creditNoteNo) {
        toast(`Credit note ${res.issued.creditNoteNo} for ${money(res.issued.amount)} – use it as payment for the new items`, 'success')
        navigator.clipboard?.writeText(res.issued.creditNoteNo).catch(() => {})
        navigate('/pos')
      } else {
        toast(`Refunded ${money(res.saleReturn.total)} via ${label(method)}${res.issued?.code ? ` – gift card ${res.issued.code}` : ''}`, 'success')
        onDone()
      }
    } catch (e: any) { toast(e.message, 'error') }
  }

  return (
    <Modal title="Return or exchange" size="wide" onClose={onClose} footer={<>
      <span className="bold" style={{ marginRight: 'auto' }}>Refund approx. {money(amount)}</span>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={!reason || amount <= 0} onClick={submit}>{exchange ? 'Issue credit & exchange' : 'Refund'}</button>
    </>}>
      <table className="table">
        <thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Returned</th><th className="num">Return now</th></tr></thead>
        <tbody>{items.map((i) => (
          <tr key={i.id}><td>{i.name}</td><td className="num">{i.quantity}</td><td className="num">{i.returnedQty}</td>
            <td className="num"><input className="input" style={{ width: 90 }} type="number" min={0} max={i.quantity - i.returnedQty} value={qty[i.id] ?? 0}
              onChange={(e) => setQty({ ...qty, [i.id]: Math.min(i.quantity - i.returnedQty, Math.max(0, Number(e.target.value))) })} /></td></tr>))}
        </tbody>
      </table>
      <div className="form-grid mt">
        <Field label="Reason *"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, wrong item, changed mind…" /></Field>
        <Field label="Refund method">
          <select className="input" value={method} disabled={exchange} onChange={(e) => setMethod(e.target.value)}>
            {['cash', 'card', 'wallet', 'store_credit', 'credit_note', 'gift_card', 'account'].map((m) => <option key={m} value={m}>{label(m)}</option>)}
          </select>
        </Field>
        <label className="checkbox"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Return items to stock</label>
        <label className="checkbox"><input type="checkbox" checked={exchange} onChange={(e) => setExchange(e.target.checked)} /> Exchange (issue credit note for a new sale)</label>
      </div>
      <div className="muted small mt">Refunds may require manager approval depending on store settings.</div>
    </Modal>
  )
}
