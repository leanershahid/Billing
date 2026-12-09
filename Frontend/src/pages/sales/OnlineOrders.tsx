import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, ExternalLink, PackageCheck } from 'lucide-react'
import { api } from '../../api/client'
import type { Order, OrderDetail } from '../../api/types'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { useLookup } from '../../components/ResourcePage'
import { Badge, DataTable, Field, Modal, PageHead, StatusBadge, Tabs } from '../../components/ui'
import { dateTime, label, money } from '../../lib/format'

const FLOW = ['received', 'accepted', 'picking', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'collected']

/** Online / phone / delivery-platform orders: accept, pick (with substitutions), mark ready, notify, hand over. */
export function OnlineOrdersPage() {
  const { toast } = useApp()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'active' | 'done'>('active')
  const [orders, setOrders] = useState<Order[]>([])
  const [open, setOpen] = useState<OrderDetail | null>(null)

  const load = () => api.get<{ items: Order[] }>(`/orders?pageSize=200&sort=-createdAt${tab === 'active' ? '&status=pending,open' : ''}`)
    .then((r) => setOrders(r.items.filter((o) => o.channel !== 'pos' && (tab === 'active' ? !['delivered', 'collected'].includes(o.fulfillmentStatus ?? '') : true))))
    .catch((e) => toast(e.message, 'error'))
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [tab]) // eslint-disable-line

  const setStatus = async (o: Order, status: string, notify = true) => {
    await api.post(`/pos/orders/${o.id}/fulfillment`, { fulfillmentStatus: status, notify })
    toast(`${o.orderNumber}: ${label(status)}${notify ? ' – customer notified' : ''}`, 'success')
    load()
    if (open) setOpen(await api.get(`/pos/orders/${o.id}`))
  }

  return (
    <Page>
      <PageHead title="Online, pickup & delivery" sub="Orders from the web shop, phone and delivery platforms">
        <a className="btn" href="/shop" target="_blank" rel="noreferrer"><ExternalLink /> Open web shop</a>
      </PageHead>
      <Tabs tabs={[{ id: 'active', label: 'Active' }, { id: 'done', label: 'All' }]} value={tab} onChange={setTab} />
      <div className="card">
        <DataTable rows={orders} empty="No online orders." onRowClick={async (o) => setOpen(await api.get(`/pos/orders/${o.id}`))} columns={[
          { key: 'orderNumber', header: 'Order', render: (o) => <span className="mono">{o.orderNumber}</span> },
          { key: 'channel', header: 'Channel', render: (o) => <Badge tone="info">{label(o.channel)}</Badge> },
          { key: 'orderType', header: 'Fulfilment', render: (o) => label(o.orderType) },
          { key: 'customerName', header: 'Customer', render: (o) => <>{o.customerName}<div className="muted small">{o.customerPhone}</div></> },
          { key: 'scheduledFor', header: 'For', render: (o) => o.scheduledFor ? dateTime(o.scheduledFor) : 'ASAP' },
          { key: 'fulfillmentStatus', header: 'Progress', render: (o) => <StatusBadge status={o.fulfillmentStatus} /> },
          { key: 'balanceDue', header: 'Payment', render: (o) => o.balanceDue > 0 ? <Badge tone="warning">Due {money(o.balanceDue)}</Badge> : <Badge tone="success">Paid</Badge> },
          { key: 'total', header: 'Total', num: true, render: (o) => money(o.total) },
        ]} />
      </div>
      {open && <FulfilModal detail={open} onClose={() => setOpen(null)} onStatus={setStatus} onReload={async () => setOpen(await api.get(`/pos/orders/${open.order.id}`))}
        onCollect={() => navigate(`/pos?order=${open.order.id}`)} />}
    </Page>
  )
}

function FulfilModal({ detail, onClose, onStatus, onReload, onCollect }: {
  detail: OrderDetail; onClose: () => void; onStatus: (o: Order, s: string, n?: boolean) => void; onReload: () => void; onCollect: () => void
}) {
  const o = detail.order
  const products = useLookup('products')
  const [subFor, setSubFor] = useState<string | null>(null)
  const pick = async (itemId: string, pickedQty: number, substituteProductId?: string) => {
    await api.post(`/pos/items/${itemId}/pick`, { pickedQty, substituteProductId })
    onReload()
  }
  const idx = FLOW.indexOf(o.fulfillmentStatus ?? 'received')
  const next = o.orderType === 'delivery'
    ? ['accepted', 'picking', 'ready', 'out_for_delivery', 'delivered']
    : ['accepted', 'picking', 'ready', 'collected']
  return (
    <Modal title={`${o.orderNumber} · ${label(o.orderType)}`} size="wide" onClose={onClose} footer={<>
      {o.balanceDue > 0 && <button className="btn" onClick={onCollect}>Take payment ({money(o.balanceDue)})</button>}
      {next.filter((s) => FLOW.indexOf(s) > idx).slice(0, 1).map((s) => (
        <button key={s} className="btn btn-primary" onClick={() => onStatus(o, s)}><Bell /> Mark {label(s)}</button>
      ))}
    </>}>
      <div className="grid grid-3 mb">
        <div><div className="muted small">Customer</div><div className="bold">{o.customerName}</div><div>{o.customerPhone}</div></div>
        <div><div className="muted small">{o.orderType === 'delivery' ? 'Deliver to' : 'Pickup'}</div><div>{o.deliveryAddress ?? (o.scheduledFor ? dateTime(o.scheduledFor) : 'ASAP')}</div></div>
        <div><div className="muted small">Status</div><StatusBadge status={o.fulfillmentStatus} /> <StatusBadge status={o.status} /></div>
      </div>
      {o.notes && <div className="banner info mb">{o.notes}</div>}
      <table className="table">
        <thead><tr><th>Item</th><th className="num">Ordered</th><th>Picked</th><th>Substitute</th><th className="num">Amount</th></tr></thead>
        <tbody>{detail.items.filter((i) => !i.isVoid).map((i) => (
          <tr key={i.id}>
            <td>{i.name}{i.notes && <div className="muted small">{i.notes}</div>}</td>
            <td className="num">{i.quantity}</td>
            <td>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input" style={{ width: 80, height: 30 }} type="number" defaultValue={i.pickedQty ?? ''} onBlur={(e) => e.target.value !== '' && pick(i.id, Number(e.target.value), i.substituteProductId)} />
                <button className="btn btn-sm icon-btn" title="Picked in full" onClick={() => pick(i.id, i.quantity)}><PackageCheck /></button>
              </div>
            </td>
            <td>
              {subFor === i.id ? (
                <select className="input" style={{ height: 30 }} autoFocus onChange={(e) => { pick(i.id, i.quantity, e.target.value); setSubFor(null) }}>
                  <option value="">Choose…</option>
                  {products.filter((p) => p.isActive && p.productType !== 'ingredient').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              ) : i.substituteProductId ? <Badge tone="warning">{products.find((p) => p.id === i.substituteProductId)?.name}</Badge>
                : <button className="btn btn-sm" onClick={() => setSubFor(i.id)}>Substitute</button>}
            </td>
            <td className="num">{money(i.lineTotal - i.discount)}</td>
          </tr>))}
        </tbody>
      </table>
      <div className="row mt" style={{ justifyContent: 'flex-end' }}><span className="bold">Total {money(o.total)}</span></div>
      <Field label="Status timeline">
        <div className="chips">{FLOW.map((s) => <button key={s} className={`chip ${o.fulfillmentStatus === s ? 'active' : ''}`} onClick={() => onStatus(o, s, false)}>{label(s)}</button>)}</div>
      </Field>
    </Modal>
  )
}
