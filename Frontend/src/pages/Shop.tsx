import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import { api } from '../api/client'
import { Badge, Field, Spinner } from '../components/ui'
import { money, setCurrency } from '../lib/format'

interface MenuProduct { id: string; name: string; description?: string; price: number; categoryId?: string; allergens?: string; available: boolean; stock?: number; isAgeRestricted: boolean; imageUrl?: string }

/** Public online ordering: menu connected to live stock, order-ahead pickup, delivery or catering. */
export function ShopPage() {
  const [menu, setMenu] = useState<{ branchId: string; business: any; categories: any[]; products: MenuProduct[] } | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [basket, setBasket] = useState<Record<string, number>>({})
  const [form, setForm] = useState({ customerName: '', phone: '', email: '', fulfillment: 'pickup', deliveryAddress: '', scheduledFor: '', notes: '', couponCode: '' })
  const [placed, setPlaced] = useState<any | null>(null)
  const [error, setError] = useState('')
  const [track, setTrack] = useState('')
  const [tracked, setTracked] = useState<any | null>(null)

  useEffect(() => {
    api.get('/public/menu').then((m) => { setMenu(m); setCurrency(m.business?.currency ?? 'INR') }).catch((e) => setError(e.message))
  }, [])

  const items = useMemo(() => Object.entries(basket).filter(([, q]) => q > 0).map(([id, q]) => ({ product: menu?.products.find((p) => p.id === id)!, quantity: q })).filter((x) => x.product), [basket, menu])
  const subtotal = items.reduce((s, i) => s + i.product.price * i.quantity, 0)
  const change = (id: string, d: number) => setBasket((b) => {
    const p = menu?.products.find((x) => x.id === id)
    const next = Math.max(0, (b[id] ?? 0) + d)
    return { ...b, [id]: p?.stock != null ? Math.min(next, Math.floor(p.stock)) : next }
  })

  const place = async () => {
    setError('')
    try {
      const r = await api.post('/public/orders', {
        ...form, branchId: menu?.branchId, scheduledFor: form.scheduledFor ? new Date(form.scheduledFor).toISOString() : null,
        couponCode: form.couponCode || null, items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })), paymentMethod: 'pay_on_pickup',
      })
      setPlaced(r); setBasket({})
    } catch (e: any) { setError(e.message) }
  }

  if (!menu) return <div className="shop">{error ? <div className="banner danger" role="alert">{error}</div> : <Spinner />}</div>

  return (
    <div className="shop">
      <div className="shop-hero">
        <h1 style={{ fontSize: 30 }}>{menu.business?.name ?? 'Order online'}</h1>
        <div style={{ opacity: .85, marginTop: 6 }}>Fresh from our bakery, kitchen and market · order ahead for pickup or delivery</div>
      </div>
      {placed ? (
        <div className="card card-pad stack" style={{ maxWidth: 560 }}>
          <h2>Thank you! 🎉</h2>
          <p>Your order <b className="mono">{placed.orderNumber}</b> ({money(placed.total)}) has been received. We'll text you when it's ready.</p>
          <button className="btn btn-primary" onClick={() => setPlaced(null)}>Order something else</button>
        </div>
      ) : (
        <div className="shop-grid">
          <div>
            <div className="chips mb">
              <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat(null)}>Everything</button>
              {menu.categories.filter((c) => menu.products.some((p) => p.categoryId === c.id)).map((c) => (
                <button key={c.id} className={`chip ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>
              ))}
            </div>
            <div className="grid grid-3">
              {menu.products.filter((p) => !cat || p.categoryId === cat).map((p) => (
                <div key={p.id} className="card menu-card" style={{ opacity: p.available ? 1 : .55 }}>
                  {p.imageUrl && <img src={p.imageUrl} alt="" style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8 }} />}
                  <div className="row between"><b>{p.name}</b><span className="bold" style={{ color: 'var(--primary)' }}>{money(p.price)}</span></div>
                  {p.description && <div className="muted small">{p.description}</div>}
                  {p.allergens && <div className="small muted">Allergens: {p.allergens}</div>}
                  <div className="row between" style={{ marginTop: 'auto' }}>
                    {!p.available ? <Badge tone="danger">Sold out</Badge> : p.stock != null && p.stock < 10 ? <Badge tone="warning">Only {Math.floor(p.stock)} left</Badge> : <span />}
                    {p.available && !p.isAgeRestricted && (basket[p.id] ? (
                      <div className="qty"><button onClick={() => change(p.id, -1)}><Minus size={14} /></button><input readOnly value={basket[p.id]} /><button onClick={() => change(p.id, 1)}><Plus size={14} /></button></div>
                    ) : <button className="btn btn-sm btn-primary" onClick={() => change(p.id, 1)}>Add</button>)}
                    {p.isAgeRestricted && <span className="muted small">In-store only</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card card-pad stack" style={{ position: 'sticky', top: 16 }}>
            <h2><ShoppingBag size={18} /> Your order</h2>
            {items.length === 0 ? <div className="muted">Your basket is empty</div> : items.map((i) => (
              <div key={i.product.id} className="row between"><span>{i.quantity} × {i.product.name}</span><span>{money(i.product.price * i.quantity)}</span></div>
            ))}
            <hr />
            <div className="row between bold"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div className="muted small">Taxes, promotions and fees are calculated when your order is confirmed.</div>
            <div className="chips">{['pickup', 'delivery', 'catering'].map((f) => <button key={f} className={`chip ${form.fulfillment === f ? 'active' : ''}`} onClick={() => setForm({ ...form, fulfillment: f })}>{f[0].toUpperCase() + f.slice(1)}</button>)}</div>
            <Field label="Name"><input className="input" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Email (optional)"><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            {form.fulfillment !== 'pickup' && <Field label="Delivery address"><textarea className="input" value={form.deliveryAddress} onChange={(e) => setForm({ ...form, deliveryAddress: e.target.value })} /></Field>}
            <Field label="When (leave blank for ASAP)"><input className="input" type="datetime-local" value={form.scheduledFor} onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })} /></Field>
            <Field label="Notes / allergies"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            <Field label="Coupon code"><input className="input mono" value={form.couponCode} onChange={(e) => setForm({ ...form, couponCode: e.target.value.toUpperCase() })} /></Field>
            {error && <div className="banner danger" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg" disabled={!items.length || !form.customerName || !form.phone} onClick={place}>Place order · pay on pickup</button>
            <hr />
            <Field label="Track an order">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input mono" value={track} onChange={(e) => setTrack(e.target.value)} placeholder="WEB-…" />
                <button className="btn" onClick={() => api.get(`/public/orders/${encodeURIComponent(track)}`).then(setTracked).catch((e) => setTracked({ error: e.message }))}>Check</button>
              </div>
            </Field>
            {tracked && (tracked.error ? <div className="muted">{tracked.error}</div> : <div>Status: <b>{tracked.fulfillmentStatus ?? tracked.status}</b> · {money(tracked.total)}</div>)}
          </div>
        </div>
      )}
    </div>
  )
}
