import { useEffect, useState } from 'react'
import { PackageOpen, Plus, Sparkles, Trash2, Undo2, Wallet } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, useLookup } from '../../components/ResourcePage'
import { DataTable, Field, Modal, PageHead, StatusBadge, Tabs } from '../../components/ui'
import { money, num } from '../../lib/format'

type Tab = 'orders' | 'suggestions' | 'suppliers' | 'invoices' | 'returns' | 'receipts'

export function PurchasingPage() {
  const [tab, setTab] = useState<Tab>('orders')
  const [po, setPo] = useState<any | null>(null)
  const [tick, setTick] = useState(0)
  const [returning, setReturning] = useState(false)
  const refresh = () => setTick((t) => t + 1)
  return (
    <Page>
      <PageHead title="Purchasing" sub="Suppliers, purchase orders, deliveries, supplier invoices and returns">
        <button className="btn" onClick={() => setReturning(true)}><Undo2 /> Return to supplier</button>
        <button className="btn btn-primary" onClick={() => setPo({ items: [], status: 'draft' })}><Plus /> New purchase order</button>
      </PageHead>
      <Tabs tabs={[{ id: 'orders', label: 'Purchase orders' }, { id: 'suggestions', label: 'Reorder suggestions' }, { id: 'suppliers', label: 'Suppliers' },
        { id: 'invoices', label: 'Supplier invoices' }, { id: 'receipts', label: 'Deliveries' }, { id: 'returns', label: 'Purchase returns' }]} value={tab} onChange={setTab} />
      {tab === 'orders' && (
        <ResourcePage key={tick} embedded readOnly title="POs" endpoint="purchase-orders" onRowClick={async (r) => {
          const items = await api.get(`/purchase-order-items?purchaseOrderId=${r.id}&pageSize=500`)
          setPo({ ...r, items: items.items })
        }} columns={[{ key: 'poNumber', header: 'PO', render: (r: any) => <span className="mono">{r.poNumber}</span> }, col.dateTime('orderDate', 'Date'),
          col.lookup('supplierId', 'Supplier', 'suppliers'), col.date('expectedDate', 'Expected'), col.status('status', 'Status'), col.money('total', 'Total')]} />
      )}
      {tab === 'suggestions' && <Suggestions onCreate={(p) => setPo(p)} />}
      {tab === 'suppliers' && (
        <ResourcePage embedded title="Suppliers" endpoint="suppliers" permission="purchasing.manage" defaults={{ isActive: true, balance: 0 }}
          columns={[col.text('name', 'Supplier'), col.text('contactName', 'Contact'), col.text('phone', 'Phone'), col.text('email', 'Email'), col.text('paymentTerms', 'Terms'), col.money('balance', 'Balance owed')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'contactName', label: 'Contact' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
            { key: 'paymentTerms', label: 'Payment terms' }, { key: 'taxNumber', label: 'Tax number' }, { key: 'address', label: 'Address', type: 'textarea' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
      )}
      {tab === 'invoices' && (
        <ResourcePage key={tick} embedded title="Supplier invoices" endpoint="supplier-invoices" permission="purchasing.manage" noDelete defaults={{ status: 'unpaid', paidAmount: 0 }}
          columns={[col.text('invoiceNo', 'Invoice'), col.lookup('supplierId', 'Supplier', 'suppliers'), col.date('invoiceDate', 'Date'), col.date('dueDate', 'Due'),
            col.money('amount', 'Amount'), col.money('paidAmount', 'Paid'), col.status('status', 'Status')]}
          rowActions={(r, reload) => r.status !== 'paid' && <PayInvoice invoice={r} onDone={reload} />}
          fields={[{ key: 'invoiceNo', label: 'Invoice number', required: true }, { key: 'supplierId', label: 'Supplier', type: 'lookup', lookup: 'suppliers', required: true },
            { key: 'invoiceDate', label: 'Invoice date', type: 'date', required: true }, { key: 'dueDate', label: 'Due date', type: 'date' }, { key: 'amount', label: 'Amount', type: 'money', required: true },
            { key: 'purchaseOrderId', label: 'Purchase order', type: 'lookup', lookup: 'purchase-orders' }]} />
      )}
      {tab === 'receipts' && (
        <ResourcePage embedded readOnly title="Deliveries" endpoint="goods-receipts" columns={[{ key: 'receiptNo', header: 'Receipt', render: (r: any) => <span className="mono">{r.receiptNo}</span> },
          col.dateTime('createdAt', 'Received'), col.lookup('supplierId', 'Supplier', 'suppliers'), col.lookup('purchaseOrderId', 'PO', 'purchase-orders'), col.money('total', 'Value')]} />
      )}
      {tab === 'returns' && (
        <ResourcePage key={tick} embedded readOnly title="Returns" endpoint="purchase-returns" columns={[{ key: 'returnNo', header: 'Return', render: (r: any) => <span className="mono">{r.returnNo}</span> },
          col.dateTime('createdAt', 'Date'), col.lookup('supplierId', 'Supplier', 'suppliers'), col.text('reason', 'Reason'), col.money('total', 'Value')]} />
      )}
      {po && <PoModal po={po} onClose={() => setPo(null)} onSaved={() => { setPo(null); refresh() }} />}
      {returning && <ReturnModal onClose={() => setReturning(false)} onDone={() => { setReturning(false); refresh(); setTab('returns') }} />}
    </Page>
  )
}

function PayInvoice({ invoice, onDone }: { invoice: any; onDone: () => void }) {
  const { toast } = useApp()
  return <button className="btn btn-sm" onClick={async () => {
    const v = window.prompt('Payment amount', String(invoice.amount - invoice.paidAmount))
    if (!v) return
    try { await api.post(`/purchasing/invoices/${invoice.id}/pay`, { amount: Number(v) }); toast('Payment recorded', 'success'); onDone() } catch (e: any) { toast(e.message, 'error') }
  }}><Wallet /> Pay</button>
}

function Suggestions({ onCreate }: { onCreate: (po: any) => void }) {
  const { branchId } = useApp()
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { api.get<any[]>(`/purchasing/suggestions?branchId=${branchId ?? ''}`).then(setRows) }, [branchId])
  const bySupplier: Record<string, any[]> = rows.reduce((m: Record<string, any[]>, r) => ({ ...m, [r.supplierId ?? 'none']: [...(m[r.supplierId ?? 'none'] ?? []), r] }), {})
  return (
    <div className="stack">
      {rows.length === 0 && <div className="card empty">Everything is above its reorder level.</div>}
      {Object.entries(bySupplier).map(([sid, list]) => (
        <div className="card" key={sid}>
          <div className="card-head"><h3>{list[0].supplierName}</h3><div className="spacer" />
            <button className="btn btn-sm btn-primary" disabled={sid === 'none'} onClick={() => onCreate({
              supplierId: sid, status: 'draft', items: list.map((r) => ({ productId: r.productId, quantity: r.suggestedQty, unitCost: r.unitCost, taxRate: 0 })),
            })}><Sparkles /> Create PO</button></div>
          <DataTable rows={list.map((r) => ({ ...r, id: r.productId }))} columns={[
            { key: 'name', header: 'Product' }, { key: 'onHand', header: 'On hand', num: true, render: (r) => num(r.onHand) }, { key: 'reorderLevel', header: 'Reorder at', num: true },
            { key: 'suggestedQty', header: 'Suggested', num: true }, { key: 'unitCost', header: 'Unit cost', num: true, render: (r) => money(r.unitCost) },
          ]} />
        </div>
      ))}
    </div>
  )
}

function PoModal({ po, onClose, onSaved }: { po: any; onClose: () => void; onSaved: () => void }) {
  const { toast, branchId } = useApp()
  const suppliers = useLookup('suppliers')
  const products = useLookup('products')
  const [p, setP] = useState<any>(po)
  const [items, setItems] = useState<any[]>(po.items ?? [])
  const [receiving, setReceiving] = useState<Record<string, any>>({})
  const [invoiceNo, setInvoiceNo] = useState('')
  const editable = !p.id || ['draft', 'ordered'].includes(p.status)
  const receivable = p.id && ['ordered', 'partial', 'draft'].includes(p.status)
  const total = items.reduce((s, i) => s + i.quantity * i.unitCost * (1 + (i.taxRate ?? 0)), 0)

  const save = async (status?: string) => {
    const body = { supplierId: p.supplierId, branchId, expectedDate: p.expectedDate || null, notes: p.notes, status: status ?? p.status, items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost, taxRate: i.taxRate ?? 0 })) }
    try {
      if (p.id) await api.put(`/purchasing/orders/${p.id}`, body)
      else await api.post('/purchasing/orders', body)
      toast('Purchase order saved', 'success'); onSaved()
    } catch (e: any) { toast(e.message, 'error') }
  }
  const receive = async () => {
    try {
      await api.post(`/purchasing/orders/${p.id}/receive`, {
        invoiceNo: invoiceNo || undefined,
        items: Object.entries(receiving).filter(([, r]) => r.quantity > 0).map(([itemId, r]) => ({ itemId, ...r })),
      })
      toast('Delivery received into stock', 'success'); onSaved()
    } catch (e: any) { toast(e.message, 'error') }
  }

  return (
    <Modal title={p.id ? <>{p.poNumber} <StatusBadge status={p.status} /></> : 'New purchase order'} size="xwide" onClose={onClose} footer={<>
      {editable && <button className="btn" onClick={() => save('draft')}>Save draft</button>}
      {editable && <button className="btn btn-primary" onClick={() => save('ordered')} disabled={!p.supplierId || !items.length}>Save & mark ordered</button>}
      {receivable && <button className="btn btn-primary" onClick={receive} disabled={!Object.values(receiving).some((r) => r.quantity > 0)}><PackageOpen /> Receive delivery</button>}
      {p.id && p.status === 'draft' && <button className="btn btn-danger" onClick={async () => { await api.post(`/purchasing/orders/${p.id}/status/cancelled`); onSaved() }}>Cancel PO</button>}
    </>}>
      <div className="form-grid mb">
        <Field label="Supplier *">
          <select className="input" disabled={!editable} value={p.supplierId ?? ''} onChange={(e) => setP({ ...p, supplierId: e.target.value })}>
            <option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Expected delivery"><input className="input" type="date" disabled={!editable} value={p.expectedDate ?? ''} onChange={(e) => setP({ ...p, expectedDate: e.target.value })} /></Field>
      </div>
      <table className="table">
        <thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Tax %</th><th className="num">Line</th>
          {receivable && <><th className="num">Received</th><th className="num">Receive now</th><th>Batch</th><th>Expiry</th></>}<th /></tr></thead>
        <tbody>{items.map((i, idx) => (
          <tr key={i.id ?? idx}>
            <td>{editable ? (
              <select className="input" value={i.productId} onChange={(e) => { const pr = products.find((x) => x.id === e.target.value); setItems(items.map((x, j) => j === idx ? { ...x, productId: e.target.value, unitCost: pr?.cost ?? x.unitCost } : x)) }}>
                <option value="">Choose…</option>{products.filter((x) => ['stocked', 'ingredient', 'prepared'].includes(x.productType)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>) : products.find((x) => x.id === i.productId)?.name}</td>
            <td className="num">{editable ? <input className="input" style={{ width: 90 }} type="number" value={i.quantity} onChange={(e) => setItems(items.map((x, j) => j === idx ? { ...x, quantity: Number(e.target.value) } : x))} /> : num(i.quantity, 3)}</td>
            <td className="num">{editable ? <input className="input" style={{ width: 100 }} type="number" step="0.01" value={i.unitCost} onChange={(e) => setItems(items.map((x, j) => j === idx ? { ...x, unitCost: Number(e.target.value) } : x))} /> : money(i.unitCost)}</td>
            <td className="num">{editable ? <input className="input" style={{ width: 70 }} type="number" value={(i.taxRate ?? 0) * 100} onChange={(e) => setItems(items.map((x, j) => j === idx ? { ...x, taxRate: Number(e.target.value) / 100 } : x))} /> : `${(i.taxRate ?? 0) * 100}%`}</td>
            <td className="num">{money(i.quantity * i.unitCost)}</td>
            {receivable && <>
              <td className="num">{num(i.receivedQty ?? 0, 3)}</td>
              <td className="num"><input className="input" style={{ width: 90 }} type="number" placeholder={String(Math.max(0, i.quantity - (i.receivedQty ?? 0)))} value={receiving[i.id]?.quantity ?? ''}
                onChange={(e) => setReceiving({ ...receiving, [i.id]: { ...receiving[i.id], quantity: Number(e.target.value) } })} /></td>
              <td><input className="input" style={{ width: 100 }} value={receiving[i.id]?.batchNo ?? ''} onChange={(e) => setReceiving({ ...receiving, [i.id]: { ...receiving[i.id], batchNo: e.target.value } })} /></td>
              <td><input className="input" style={{ width: 140 }} type="date" value={receiving[i.id]?.expiryDate ?? ''} onChange={(e) => setReceiving({ ...receiving, [i.id]: { ...receiving[i.id], expiryDate: e.target.value || undefined } })} /></td>
            </>}
            <td>{editable && <button className="btn btn-ghost icon-btn" onClick={() => setItems(items.filter((_, j) => j !== idx))}><Trash2 /></button>}</td>
          </tr>))}
        </tbody>
      </table>
      {editable && <button className="btn btn-sm mt" onClick={() => setItems([...items, { productId: '', quantity: 1, unitCost: 0, taxRate: 0 }])}><Plus /> Add line</button>}
      <div className="row mt between">
        {receivable ? <Field label="Supplier invoice number (creates a payable)"><input className="input" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></Field> : <span />}
        <div className="bold" style={{ fontSize: 18 }}>Total {money(total)}</div>
      </div>
    </Modal>
  )
}

function ReturnModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { toast, branchId } = useApp()
  const suppliers = useLookup('suppliers')
  const products = useLookup('products')
  const [supplierId, setSupplierId] = useState('')
  const [reason, setReason] = useState('')
  const [lines, setLines] = useState<any[]>([{ productId: '', quantity: 1, unitCost: 0 }])
  const save = async () => {
    try { await api.post('/purchasing/returns', { supplierId, branchId, reason, items: lines.filter((l) => l.productId) }); toast('Return recorded – stock and supplier balance updated', 'success'); onDone() }
    catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Modal title="Return to supplier" size="wide" onClose={onClose} footer={<button className="btn btn-primary" disabled={!supplierId} onClick={save}>Record return</button>}>
      <div className="form-grid mb">
        <Field label="Supplier"><select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, short-dated, wrong item" /></Field>
      </div>
      {lines.map((l, i) => (
        <div className="row mb" key={i} style={{ flexWrap: 'nowrap' }}>
          <select className="input" value={l.productId} onChange={(e) => { const p = products.find((x) => x.id === e.target.value); setLines(lines.map((x, j) => j === i ? { ...x, productId: e.target.value, unitCost: p?.cost ?? 0 } : x)) }}>
            <option value="">Product…</option>{products.filter((p) => ['stocked', 'ingredient'].includes(p.productType)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input className="input" style={{ width: 100 }} type="number" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} />
          <input className="input" style={{ width: 110 }} type="number" step="0.01" value={l.unitCost} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, unitCost: Number(e.target.value) } : x))} />
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => setLines([...lines, { productId: '', quantity: 1, unitCost: 0 }])}>Add line</button>
    </Modal>
  )
}
