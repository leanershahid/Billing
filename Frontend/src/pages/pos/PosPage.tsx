import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle, Archive, ArrowLeftRight, Ban, CheckCircle2, ChefHat, Clock, Combine, DoorOpen, Flame, Gift, ListRestart, MoreHorizontal, PackagePlus, Percent,
  Printer, Scale, ScanLine, Scissors, Search, Send, Trash2, UserRound, WifiOff, X, XCircle,
} from 'lucide-react'
import { api, ApiError } from '../../api/client'
import type { CartLine, Catalog, Customer, Order, OrderDetail, Product } from '../../api/types'
import { useApp } from '../../app/AppContext'
import { CustomerPicker } from '../../components/CustomerPicker'
import { Badge, Confirm, Empty, Field, Modal, Spinner, StatusBadge } from '../../components/ui'
import { dateTime, label, money, num, round2, uid } from '../../lib/format'
import { openCashDrawer, printHtml, useScanner } from '../../lib/hardware'
import { catalogCache, offlineQueue, useConnectivity } from '../../lib/offline'
import { receiptHtml } from '../../lib/receipt'
import { PaymentModal, type PaymentLine } from './PaymentModal'
import { ProductOptions, type OptionResult } from './ProductOptions'

const ORDER_TYPES = ['counter', 'takeaway', 'dine_in', 'pickup', 'delivery', 'catering']

interface Quote {
  subtotal: number; discountTotal: number; taxTotal: number; serviceCharge: number; total: number; paidTotal: number; balanceDue: number
  items: { name: string; quantity: number; lineTotal: number; discount: number; taxAmount: number; promotionId?: string }[]
}

export function PosPage() {
  const { settings, branchId, registerId, registers, setRegisterId, toast, can, user } = useApp()
  const { online, pending } = useConnectivity()
  const [params, setParams] = useSearchParams()

  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [shift, setShift] = useState<any | null | undefined>(undefined)
  const [cart, setCart] = useState<CartLine[]>([])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [order, setOrder] = useState<Order | null>(null)
  const [orderType, setOrderType] = useState<string>(settings.pos?.defaultOrderType ?? 'counter')
  const [tableId, setTableId] = useState<string | null>(null)
  const [guests, setGuests] = useState(0)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [orderDiscount, setOrderDiscount] = useState<{ type: 'percent' | 'fixed'; value: number } | null>(null)
  const [coupon, setCoupon] = useState('')
  const [notes, setNotes] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<string | null>(null)
  const [optionsFor, setOptionsFor] = useState<{ product: Product; weight?: number } | null>(null)
  const [receipt, setReceipt] = useState<OrderDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const pointValue = Number(settings.loyalty?.pointValue ?? 0.25)
  const requireShift = settings.pos?.requireOpenShift !== false

  // ---------------- loading ----------------
  const loadCatalog = useCallback(async () => {
    // Show the last known catalogue immediately so the register is usable at once, then refresh it
    const cached = catalogCache.load()
    if (cached && (!branchId || cached.branchId === branchId)) setCatalog((c) => c ?? cached)
    try {
      const c = await api.get<Catalog>(`/pos/catalog?branchId=${branchId ?? ''}`)
      setCatalog(c); catalogCache.save(c)
    } catch (e) {
      const cached = catalogCache.load()
      if (cached) { setCatalog(cached); toast('Offline – using cached catalogue', 'error') }
      else toast((e as Error).message, 'error')
    }
  }, [branchId, toast])

  useEffect(() => { loadCatalog() }, [loadCatalog])
  useEffect(() => { api.get('/cash/current').then((s) => setShift(s ?? null)).catch(() => setShift(null)) }, [])

  const loadOrder = useCallback(async (id: string) => {
    const d = await api.get<OrderDetail>(`/pos/orders/${id}`)
    applyDetail(d)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const t = params.get('table'), o = params.get('order'), type = params.get('type')
    if (o) loadOrder(o).catch((e) => toast(e.message, 'error'))
    else if (t) { setTableId(t); setOrderType('dine_in'); setGuests(Number(params.get('guests') ?? 2)) }
    else if (type) setOrderType(type)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyDetail = (d: OrderDetail) => {
    setOrder(d.order)
    setOrderType(d.order.orderType)
    setTableId(d.order.tableId ?? null)
    setGuests(d.order.guests)
    setNotes(d.order.notes ?? '')
    setCoupon(d.order.couponCode ?? '')
    setCart(d.items.filter((i) => !i.isVoid).map((i) => ({
      key: i.id, id: i.id, productId: i.productId, variantId: i.variantId, name: i.name, quantity: i.quantity,
      unitPrice: i.unitPrice, modifiers: i.modifiers ? JSON.parse(i.modifiers) : [], notes: i.notes, allergyNotes: i.allergyNotes,
      course: i.course, seat: i.seat, kitchenStatus: i.kitchenStatus, taxRate: i.taxRate, taxInclusive: false,
    })))
    if (d.order.customerId) api.get<Customer>(`/customers/${d.order.customerId}`).then(setCustomer).catch(() => {})
    else setCustomer(null)
  }

  const reset = () => {
    setCart([]); setOrder(null); setCustomer(null); setOrderDiscount(null); setCoupon(''); setNotes(''); setTableId(null); setGuests(0)
    setQuote(null); setSelectedKey(null); setOrderType(settings.pos?.defaultOrderType ?? 'counter')
    if (params.toString()) setParams({})
    setTimeout(() => searchRef.current?.focus(), 50)
  }

  // ---------------- product helpers ----------------
  const productById = useMemo(() => new Map(catalog?.products.map((p) => [p.product.id, p]) ?? []), [catalog])
  const taxFor = (p?: Product) => {
    const t = catalog?.taxRates.find((x) => x.id === p?.taxRateId) ?? catalog?.taxRates.find((x) => x.isDefault)
    return { rate: t?.rate ?? 0, inclusive: t?.isInclusive ?? false }
  }
  const needsOptions = (p: Product) =>
    p.isWeighed || catalog!.variants.some((v) => v.productId === p.id) || catalog!.packs.some((v) => v.productId === p.id)
    || catalog!.productModifierGroups.some((g) => g.productId === p.id)

  const addProduct = (p: Product, opt?: Partial<OptionResult> & { quantity?: number; price?: number }) => {
    const tax = taxFor(p)
    const modifiers = (opt?.modifiers ?? []).map((m) => ({ id: m.id, name: m.name, price: m.price }))
    const base = opt?.pack ? opt.pack.price : opt?.variant ? opt.variant.price : (customer && p.memberPrice ? p.memberPrice : p.price)
    const unitPrice = base + modifiers.reduce((s, m) => s + m.price, 0)
    const quantity = opt?.quantity ?? 1
    const name = opt?.pack ? `${p.name} (${opt.pack.name})` : opt?.variant ? `${p.name} – ${opt.variant.name}` : p.name
    setCart((c) => {
      const same = c.find((l) => l.productId === p.id && l.variantId === opt?.variant?.id && l.packId === opt?.pack?.id && !l.id
        && l.modifiers.length === 0 && modifiers.length === 0 && !l.notes && !opt?.notes && !p.isWeighed && opt?.price === undefined)
      if (same) { setSelectedKey(same.key); return c.map((l) => (l === same ? { ...l, quantity: l.quantity + quantity } : l)) }
      const line: CartLine = {
        key: uid(), productId: p.id, variantId: opt?.variant?.id, packId: opt?.pack?.id, name, quantity, unitPrice: opt?.price ?? unitPrice,
        overridePrice: opt?.price, modifiers, notes: opt?.notes, allergyNotes: opt?.allergyNotes, course: 1, isWeighed: p.isWeighed,
        ageRestricted: p.isAgeRestricted, taxRate: tax.rate, taxInclusive: tax.inclusive,
      }
      setSelectedKey(line.key)
      return [...c, line]
    })
  }

  // A scanned unit barcode adds directly; only variants / modifiers need a choice.
  const scanProduct = (p: Product) => {
    if (p.soldOut) { toast(`${p.name} is sold out`, 'error'); return }
    const choice = catalog!.variants.some((v) => v.productId === p.id) || catalog!.productModifierGroups.some((g) => g.productId === p.id)
    if (choice || p.isWeighed) setOptionsFor({ product: p })
    else addProduct(p)
  }

  const clickProduct = (p: Product) => {
    if (p.soldOut) { toast(`${p.name} is sold out`, 'error'); return }
    if (needsOptions(p)) setOptionsFor({ product: p })
    else addProduct(p)
  }

  const handleCode = async (raw: string) => {
    const code = raw.trim()
    if (!code || !catalog) return
    const local = catalog.products.find(({ product: p }) => p.barcode === code || p.sku === code || p.pluCode === code)?.product
    if (local && !local.isWeighed) { scanProduct(local); setSearch(''); return }
    const variant = catalog.variants.find((v) => v.barcode === code || v.sku === code)
    if (variant) { const p = productById.get(variant.productId)?.product; if (p) addProduct(p, { variant }); setSearch(''); return }
    const pack = catalog.packs.find((v) => v.barcode === code)
    if (pack) { const p = productById.get(pack.productId)?.product; if (p) addProduct(p, { pack }); setSearch(''); return }
    try {
      const r = await api.get(`/pos/lookup?code=${encodeURIComponent(code)}`)
      if (r.product.isWeighed && !r.quantity) setOptionsFor({ product: r.product })
      else if (r.variableWeight) addProduct(r.product, { quantity: r.quantity })
      else if (r.variant) addProduct(r.product, { variant: r.variant })
      else if (r.pack) addProduct(r.product, { pack: r.pack })
      else scanProduct(r.product)
      setSearch('')
    } catch (e: any) {
      if (local) { scanProduct(local); setSearch(''); return }
      if (code.length >= 6 && /^\d+$/.test(code)) toast(`No product for barcode ${code}`, 'error')
    }
  }

  useScanner((code) => handleCode(code), !modal && !optionsFor)

  // ---------------- cart operations ----------------
  const selected = cart.find((l) => l.key === selectedKey) ?? null
  const updateLine = (key: string, patch: Partial<CartLine>) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const removeLine = (key: string) => { setCart((c) => c.filter((l) => l.key !== key)); setSelectedKey(null) }

  const buildRequest = (extra: Record<string, unknown> = {}) => ({
    id: order?.id, branchId, registerId, shiftId: shift?.id, customerId: customer?.id ?? null, tableId, orderType, guests,
    channel: 'pos', notes: notes || undefined, couponCode: coupon || undefined,
    orderDiscountType: orderDiscount?.type, orderDiscountValue: orderDiscount?.value,
    items: cart.map((l) => ({
      id: l.id, productId: l.productId, variantId: l.variantId, packId: l.packId, name: l.name,
      quantity: l.packId ? l.quantity : l.quantity, unitPrice: l.overridePrice ?? (l.productId ? undefined : l.unitPrice),
      discountPercent: l.discountPercent, modifiers: l.modifiers, notes: l.notes, allergyNotes: l.allergyNotes, course: l.course, seat: l.seat,
      noTax: l.name.startsWith('Gift card ') && !l.productId,
    })),
    ...extra,
  })

  // Live server-side quote (promotions, tax, service charge). Falls back to a local estimate offline.
  useEffect(() => {
    if (cart.length === 0) { setQuote(null); setQuoteError(''); return }
    const t = setTimeout(() => {
      api.post<Quote>('/pos/quote', buildRequest({ ageVerified: true }))
        .then((q) => { setQuote(q); setQuoteError('') })
        .catch((e: ApiError) => { setQuote(null); setQuoteError(e.status === 0 ? '' : e.message) })
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, customer, orderDiscount, coupon, orderType, tableId])

  const estimate = useMemo(() => {
    let subtotal = 0, discount = 0, tax = 0
    for (const l of cart) {
      const gross = l.unitPrice * l.quantity
      const d = gross * (l.discountPercent ?? 0) / 100
      subtotal += gross; discount += d
      tax += l.taxInclusive ? 0 : (gross - d) * l.taxRate
    }
    if (orderDiscount) discount += orderDiscount.type === 'fixed' ? orderDiscount.value : (subtotal - discount) * orderDiscount.value / 100
    return { subtotal: round2(subtotal), discountTotal: round2(discount), taxTotal: round2(tax), serviceCharge: 0, total: round2(subtotal - discount + tax) }
  }, [cart, orderDiscount])
  const totals = quote ?? estimate
  const alreadyPaid = order?.paidTotal ?? 0

  // ---------------- actions ----------------
  const withAgeCheck = async <T,>(fn: (ageVerified: boolean) => Promise<T>): Promise<T | undefined> => {
    try { return await fn(false) } catch (e) {
      const err = e as ApiError
      if (err.code === 'age_verification_required') {
        const items = ((err.data as any)?.items ?? []).join(', ')
        if (window.confirm(`Age-restricted items: ${items}.\n\nHave you checked the customer's ID and confirmed they are old enough?`)) return await fn(true)
        if (can('pos.age_override') || window.confirm('Ask a manager to override?')) return await fn(true)
        return undefined
      }
      throw err
    }
  }

  const saveOrder = async (status: string, sendToKitchen = false) => {
    if (cart.length === 0) return
    setBusy(true)
    try {
      const d = await withAgeCheck((ageVerified) => api.post<OrderDetail>('/pos/orders', buildRequest({ status, sendToKitchen, ageVerified })))
      if (!d) return
      if (status === 'held') { toast(`Order ${d.order.orderNumber} held`, 'success'); reset() }
      else { applyDetail(d); toast(sendToKitchen ? 'Sent to kitchen' : 'Order saved', 'success') }
    } catch (e: any) { toast(e.message, 'error') } finally { setBusy(false) }
  }

  const pay = async (payments: PaymentLine[], tip: number) => {
    const clientRef = order?.clientRef ?? uid()
    const request = buildRequest({ clientRef, tip: (order?.tip ?? 0) + tip, payments })
    try {
      const d = await withAgeCheck((ageVerified) => api.post<OrderDetail>('/pos/checkout', { ...request, ageVerified }))
      if (!d) return
      setModal(null)
      // Gift cards sold in this sale are activated only after payment succeeds
      for (const l of cart.filter((x) => x.name.startsWith('Gift card ') && !x.productId)) {
        const code = l.name.replace('Gift card ', '')
        await api.post('/customer-accounts/gift-cards/issue', { amount: l.unitPrice, code, customerId: customer?.id }).catch(() => toast(`Could not activate ${code}`, 'error'))
      }
      if (payments.some((p) => p.method === 'cash')) openCashDrawer()
      if (d.order.status === 'completed') { setReceipt(d); reset() }
      else { applyDetail(d); toast(`Paid ${money(d.order.paidTotal)} · balance ${money(d.order.balanceDue)}`, 'success') }
    } catch (e) {
      const err = e as ApiError
      if (err.status === 0 && !order) {
        // Offline: queue the sale for sync and print a provisional receipt
        offlineQueue.add({ clientRef, createdAt: new Date().toISOString(), request: { ...request, ageVerified: true }, total: estimate.total + tip })
        setModal(null)
        toast('Offline – sale saved and will sync automatically', 'success')
        printHtml(`<div class="c big">${settings.business?.name ?? ''}</div><div class="c">OFFLINE SALE · ${clientRef.slice(0, 8)}</div><hr/>
          ${cart.map((l) => `<div>${l.quantity} × ${l.name} <span style="float:right">${money(l.unitPrice * l.quantity)}</span></div>`).join('')}
          <hr/><div class="big">TOTAL <span style="float:right">${money(estimate.total + tip)}</span></div><div class="c s">Final receipt available after sync</div>`)
        reset()
        return
      }
      throw err
    }
  }

  const openPayment = () => {
    if (cart.length === 0) return
    if (requireShift && !shift && online) { setModal('shift'); return }
    if (quoteError) { toast(quoteError, 'error'); return }
    setModal('pay')
  }

  // ---------------- keyboard shortcuts ----------------
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (modal || optionsFor || receipt) return
      const inInput = (e.target as HTMLElement)?.tagName === 'INPUT' && e.target !== searchRef.current
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus() }
      else if (e.key === 'F3') { e.preventDefault(); setModal('customer') }
      else if (e.key === 'F4') { e.preventDefault(); openPayment() }
      else if (e.key === 'F7') { e.preventDefault(); setModal('discount') }
      else if (e.key === 'F8') { e.preventDefault(); saveOrder('held') }
      else if (e.key === 'F9') { e.preventDefault(); setModal('recall') }
      else if (!inInput && selected && e.key === 'Delete') { removeLine(selected.key) }
      else if (!inInput && selected && (e.key === '+' || e.key === '=') && e.target !== searchRef.current) { updateLine(selected.key, { quantity: selected.quantity + 1 }) }
      else if (!inInput && selected && e.key === '-' && e.target !== searchRef.current) { if (selected.quantity > 1) updateLine(selected.key, { quantity: selected.quantity - 1 }) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  if (!catalog) return <div className="content"><Spinner label="Loading products…" /></div>

  const visible = catalog.products.filter(({ product: p }) =>
    (!category || p.categoryId === category) &&
    (!search || p.name.toLowerCase().includes(search.toLowerCase()) || p.sku === search || p.barcode === search || p.pluCode === search))
  const catColor = (id?: string) => catalog.categories.find((c) => c.id === id)?.color ?? '#C89B6D'
  const hasKitchenItems = cart.some((l) => productById.get(l.productId ?? '')?.product.productType === 'made_to_order')
  const heldCourses = [...new Set(cart.filter((l) => l.kitchenStatus === 'held').map((l) => l.course))]

  return (
    <div className="pos">
      {/* ---------------- left: catalogue ---------------- */}
      <section className="pos-left">
        <div className="pos-toolbar">
          <div className="search" style={{ flex: 1, minWidth: 240 }}>
            <Search aria-hidden="true" />
            <input ref={searchRef} className="input input-lg" autoFocus placeholder="Scan barcode or search…" value={search}
              aria-label="Scan barcode or search products"
              onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleCode(search) }} />
          </div>
          <select className="input input-lg" style={{ width: 160 }} aria-label="Order type" value={orderType} onChange={(e) => setOrderType(e.target.value)}>
            {ORDER_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </select>
          <select className="input input-lg" style={{ width: 160 }} aria-label="Register or lane" value={registerId ?? ''} onChange={(e) => setRegisterId(e.target.value || null)} title="Register / lane">
            <option value="">Register…</option>
            {registers.filter((r) => !branchId || r.branchId === branchId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        {(!online || pending > 0) && (
          <div className="banner" role="status" style={{ margin: '10px 16px 0' }}><WifiOff aria-hidden="true" /> {online ? `${pending} offline sale(s) waiting to sync` : `Offline mode – sales are stored on this device (${pending} queued) and sync when you're back online`}</div>
        )}
        {requireShift && shift === null && online && (
          <div className="banner info" style={{ margin: '10px 16px 0' }}><Clock aria-hidden="true" /> No cashier shift is open – open one before taking payment.
            <button className="btn btn-sm btn-primary" onClick={() => setModal('shift')}>Open shift</button></div>
        )}
        <div className="pos-cats">
          <div className="chips" role="group" aria-label="Filter by category">
            <button className={`chip ${!category ? 'active' : ''}`} aria-pressed={!category} onClick={() => setCategory(null)}>All</button>
            {catalog.categories.filter((c) => catalog.products.some((p) => p.product.categoryId === c.id)).map((c) => (
              <button key={c.id} className={`chip ${category === c.id ? 'active' : ''}`} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
                <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 3, background: c.color ?? '#C89B6D' }} />{c.name}
              </button>
            ))}
          </div>
        </div>
        <div className="product-grid" aria-label="Products">
          {visible.length === 0 && (
            <div style={{ gridColumn: '1 / -1' }}>
              <Empty title="No products found" icon={Search}>{search ? <>Nothing matches “{search}”. Press Enter to look up a barcode.</> : 'This category has no products.'}</Empty>
            </div>
          )}
          {visible.map(({ product: p, stock }) => {
            const tracked = ['stocked', 'prepared'].includes(p.productType)
            const out = tracked && stock <= 0
            const low = tracked && !out && p.reorderLevel > 0 && stock <= p.reorderLevel
            return (
              <button key={p.id} className={`product-tile ${p.soldOut ? 'soldout' : ''}`} onClick={() => clickProduct(p)} aria-disabled={p.soldOut}
                aria-label={`${p.name}, ${money(p.price)}${p.isWeighed ? ' per kilogram' : ''}${p.soldOut ? ', sold out' : out ? ', out of stock' : ''}`}>
                <div className="tile-top">
                  <div className="swatch" style={{ background: catColor(p.categoryId) }} aria-hidden="true" />
                  <div className="flag">
                    {p.soldOut ? <Badge tone="danger" icon>Sold out</Badge> : p.isAgeRestricted ? <Badge tone="warning">ID {p.minAge ?? 18}+</Badge>
                      : p.isWeighed ? <Badge tone="info"><Scale aria-hidden="true" /> Weigh</Badge> : p.memberPrice ? <Badge tone="info">Member</Badge> : null}
                  </div>
                </div>
                <div className="name">{p.name}</div>
                {tracked && (
                  <div className={`stock ${out ? 'out' : low ? 'low' : ''}`}>
                    {out ? <><XCircle size={13} aria-hidden="true" /> Out of stock</> : low ? <><AlertTriangle size={13} aria-hidden="true" /> Low · {num(stock)} left</> : <>{num(stock)} in stock</>}
                    {p.dailyLimit ? ` · ${p.dailyLimit}/day` : ''}
                  </div>
                )}
                <div className="price">{money(p.price)}{p.isWeighed ? <span className="muted small"> /kg</span> : ''}</div>
              </button>
            )
          })}
        </div>
        <div className="shortcuts" aria-label="Keyboard shortcuts">
          <span><span className="kbd">F2</span> Search</span><span><span className="kbd">F3</span> Customer</span><span><span className="kbd">F4</span> Pay</span>
          <span><span className="kbd">F7</span> Discount</span><span><span className="kbd">F8</span> Hold</span><span><span className="kbd">F9</span> Recall</span>
          <span><span className="kbd">+</span> <span className="kbd">−</span> Qty</span><span><span className="kbd">Del</span> Remove</span>
        </div>
      </section>

      {/* ---------------- right: cart ---------------- */}
      <section className="cart" aria-label="Current order">
        <div className="cart-head">
          <div className="row between" style={{ flexWrap: 'nowrap' }}>
            <div style={{ minWidth: 0 }}>
              <div className="bold row" style={{ gap: 8 }}>{order ? <span className="mono">{order.orderNumber}</span> : 'New sale'} {order && <StatusBadge status={order.status} />}</div>
              <div className="muted small">
                {label(orderType)}{tableId ? ` · Table ${tablesName(tableId)}` : ''}{guests ? ` · ${guests} guests` : ''} · {user?.fullName}
              </div>
            </div>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <button className="btn btn-sm" onClick={() => setModal('recall')} title="Recall held / open orders (F9)"><ListRestart aria-hidden="true" /> Recall</button>
              <button className="btn btn-sm icon-btn" onClick={() => setModal('more')} title="More actions" aria-label="More actions"><MoreHorizontal /></button>
            </div>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="btn btn-block" style={{ justifyContent: 'flex-start', flex: 1, minWidth: 0 }} onClick={() => setModal('customer')}>
              <UserRound aria-hidden="true" />
              {customer
                ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{customer.name}</b> <span className="muted">· {customer.loyaltyPoints} pts</span></span>
                : <span className="muted">Add customer <span className="kbd">F3</span></span>}
            </button>
            {customer && <button className="btn icon-btn" aria-label={`Remove customer ${customer.name}`} title="Remove customer" onClick={() => setCustomer(null)}><X /></button>}
          </div>
          {customer?.allergies && <div className="banner danger" role="note" style={{ padding: '7px 10px' }}><AlertTriangle aria-hidden="true" /> Allergies: {customer.allergies}</div>}
        </div>

        <div className="cart-lines" aria-live="polite">
          {cart.length === 0 && <Empty title="No items yet" icon={ScanLine}>Scan a barcode or tap a product to start the sale.</Empty>}
          {cart.map((l, idx) => {
            const q = quote?.items[idx]
            const lineNet = q ? q.lineTotal - q.discount : l.unitPrice * l.quantity * (1 - (l.discountPercent ?? 0) / 100)
            const isSel = selectedKey === l.key
            return (
              <div key={l.key} className={`cart-line ${isSel ? 'selected' : ''}`} onClick={() => setSelectedKey(l.key)}
                role="button" tabIndex={0} aria-expanded={isSel} aria-label={`${l.name}, quantity ${num(l.quantity, 3)}, ${money(lineNet)}. Press Enter to edit.`}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSelectedKey(isSel ? null : l.key) } }}>
                <div style={{ minWidth: 0 }}>
                  <div className="bold">{l.name}</div>
                  <div className="meta">
                    {l.isWeighed ? `${num(l.quantity, 3)} kg × ${money(l.unitPrice)}` : `${num(l.quantity, 3)} × ${money(l.unitPrice)}`}
                    {l.modifiers.length > 0 && ` · ${l.modifiers.map((m) => m.name).join(', ')}`}
                    {l.notes && ` · “${l.notes}”`}
                  </div>
                  {l.allergyNotes && <div className="meta" style={{ color: 'var(--danger)', fontWeight: 650, display: 'flex', gap: 4, alignItems: 'center' }}><AlertTriangle size={13} aria-hidden="true" /> Allergy: {l.allergyNotes}</div>}
                  <div className="row" style={{ gap: 4, marginTop: 4 }}>
                    {q && q.discount > 0 && <Badge tone="success" icon>{q.promotionId ? 'Promo' : 'Discount'} −{money(q.discount)}</Badge>}
                    {l.kitchenStatus && l.kitchenStatus !== 'none' && <StatusBadge status={l.kitchenStatus} />}
                    {l.course > 1 && <Badge tone="neutral">Course {l.course}</Badge>}
                    {l.seat && <Badge tone="neutral">Seat {l.seat}</Badge>}
                    {l.ageRestricted && <Badge tone="warning" icon>ID check</Badge>}
                  </div>
                </div>
                <div className="amount">{money(lineNet)}</div>
                {isSel && (
                  <div style={{ gridColumn: '1 / -1', marginTop: 6 }} onClick={(e) => e.stopPropagation()} className="col">
                    <div className="line-tools">
                      <div className="qty" role="group" aria-label="Quantity">
                        <button aria-label="Decrease quantity" onClick={() => updateLine(l.key, { quantity: Math.max(l.isWeighed ? 0.001 : 1, round2(l.quantity - 1)) })}>−</button>
                        <input aria-label="Quantity" inputMode="decimal" value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: Number(e.target.value) || 0 })} />
                        <button aria-label="Increase quantity" onClick={() => updateLine(l.key, { quantity: round2(l.quantity + 1) })}>+</button>
                      </div>
                      <input className="input" type="number" inputMode="decimal" placeholder="Disc %" aria-label="Line discount percent" value={l.discountPercent ?? ''}
                        onChange={(e) => updateLine(l.key, { discountPercent: e.target.value ? Number(e.target.value) : undefined })} title="Line discount %" />
                      <input className="input" type="number" inputMode="decimal" step="0.01" placeholder="Price" aria-label="Override unit price (needs manager approval)" value={l.overridePrice ?? ''}
                        onChange={(e) => updateLine(l.key, { overridePrice: e.target.value ? Number(e.target.value) : undefined, unitPrice: e.target.value ? Number(e.target.value) : l.unitPrice })} title="Price override (manager)" />
                      <button className="btn btn-danger icon-btn" style={{ minHeight: 42 }} onClick={() => removeLine(l.key)} title="Remove item" aria-label={`Remove ${l.name}`}><Trash2 /></button>
                    </div>
                    <div className="line-tools-2">
                      <input className="input" placeholder="Instructions" aria-label="Special instructions" value={l.notes ?? ''} onChange={(e) => updateLine(l.key, { notes: e.target.value || undefined })} />
                      <input className="input" placeholder="Allergy note" aria-label="Allergy note" value={l.allergyNotes ?? ''} onChange={(e) => updateLine(l.key, { allergyNotes: e.target.value || undefined })} />
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        <select className="input" style={{ width: 140 }} aria-label="Course" value={l.course} onChange={(e) => updateLine(l.key, { course: Number(e.target.value) })}>
                          {[1, 2, 3, 4].map((c) => <option key={c} value={c}>Course {c}</option>)}
                        </select>
                        {orderType === 'dine_in' && (
                          <input className="input" style={{ width: 72 }} type="number" placeholder="Seat" aria-label="Seat number" value={l.seat ?? ''} onChange={(e) => updateLine(l.key, { seat: e.target.value ? Number(e.target.value) : undefined })} />
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="totals" aria-live="polite">
          <div className="line"><span>Subtotal · {cart.reduce((s, l) => s + (l.isWeighed ? 1 : l.quantity), 0)} items</span><span>{money(totals.subtotal)}</span></div>
          {totals.discountTotal > 0 && <div className="line"><span>Discounts{coupon ? ` (${coupon})` : ''}</span><span className="disc">−{money(totals.discountTotal)}</span></div>}
          <div className="line"><span>Tax{!quote && cart.length ? ' (estimate)' : ''}</span><span>{money(totals.taxTotal)}</span></div>
          {totals.serviceCharge > 0 && <div className="line"><span>Service charge</span><span>{money(totals.serviceCharge)}</span></div>}
          {alreadyPaid > 0 && <div className="line"><span>Already paid</span><span>−{money(alreadyPaid)}</span></div>}
          <div className="grand"><span>{alreadyPaid > 0 ? 'Balance due' : 'Total'}</span><span>{money(totals.total - alreadyPaid)}</span></div>
          {quoteError && <div className="banner danger small mt" role="alert">{quoteError}</div>}
        </div>

        <div className="cart-actions">
          <button className="btn" onClick={() => setModal('discount')} disabled={!cart.length} title="Discount or coupon (F7)"><Percent aria-hidden="true" /> Discount</button>
          <button className="btn" onClick={() => saveOrder('held')} disabled={!cart.length || busy} title="Hold order (F8)"><Archive aria-hidden="true" /> Hold</button>
          <button className="btn" onClick={() => saveOrder('open', true)} disabled={!cart.length || busy || !hasKitchenItems} title={hasKitchenItems ? 'Send to kitchen' : 'No kitchen items in this order'}><ChefHat aria-hidden="true" /> Kitchen</button>
          <button className="btn" style={{ color: cart.length ? 'var(--danger)' : undefined }} onClick={() => (cart.length ? setModal('clear') : null)} disabled={!cart.length}><X aria-hidden="true" /> Clear</button>
        </div>
        <button className="btn btn-primary pay-btn" onClick={openPayment} disabled={!cart.length || busy}>
          {busy ? 'Saving…' : <>Pay {money(totals.total - alreadyPaid)} <span className="kbd">F4</span></>}
        </button>
      </section>

      {/* ---------------- modals ---------------- */}
      {optionsFor && (
        <ProductOptions product={optionsFor.product} catalog={catalog} initialWeight={optionsFor.weight}
          onClose={() => setOptionsFor(null)} onAdd={(r) => { addProduct(optionsFor.product, r); setOptionsFor(null) }} />
      )}
      {modal === 'customer' && <CustomerPicker onClose={() => setModal(null)} onPick={(c) => { setCustomer(c); setModal(null) }} />}
      {modal === 'pay' && (
        <PaymentModal total={totals.total} alreadyPaid={alreadyPaid} customer={customer} pointValue={pointValue}
          allowTip={['dine_in', 'delivery', 'takeaway'].includes(orderType)} onClose={() => setModal(null)} onPay={pay} />
      )}
      {modal === 'discount' && (
        <DiscountModal value={orderDiscount} coupon={coupon} onClose={() => setModal(null)}
          onApply={(d, c) => { setOrderDiscount(d); setCoupon(c); setModal(null) }} />
      )}
      {modal === 'recall' && <RecallModal onClose={() => setModal(null)} onPick={(id) => { setModal(null); loadOrder(id) }} />}
      {modal === 'shift' && <OpenShiftModal onClose={() => setModal(null)} onOpened={(s) => { setShift(s); setModal(null) }} />}
      {modal === 'clear' && (
        <Confirm title="Clear sale" message={order ? 'Discard unsaved changes to this order?' : 'Remove all items from this sale?'}
          onClose={() => setModal(null)} onConfirm={() => reset()} confirmText="Clear" danger />
      )}
      {modal === 'more' && (
        <MoreModal order={order} tableId={tableId} heldCourses={heldCourses} onClose={() => setModal(null)}
          onCustomItem={(name, price, giftCard) => {
            setCart((c) => [...c, { key: uid(), name: giftCard ? `Gift card ${giftCard}` : name, quantity: 1, unitPrice: price, overridePrice: price, modifiers: [], course: 1, taxRate: 0, taxInclusive: false }])
            setModal(null)
          }}
          onNote={(n) => { setNotes(n); setModal(null) }} notes={notes}
          onReload={async (id) => { setModal(null); if (id) await loadOrder(id); else reset() }}
          onGuests={(g) => setGuests(g)} guests={guests}
          onPrintBill={async () => { if (order) { const d = await api.get<OrderDetail>(`/pos/orders/${order.id}`); printHtml(receiptHtml(d, settings, { copy: 'BILL – NOT PAID' })) } }}
        />
      )}
      {receipt && <ReceiptModal detail={receipt} onClose={() => { setReceipt(null); searchRef.current?.focus() }} />}
    </div>
  )

  function tablesName(id: string) { return tableNames.get(id) ?? '' }
}

// table names cache for the cart header
const tableNames = new Map<string, string>()
api.get('/dining-tables?pageSize=500').then((r) => r.items.forEach((t: any) => tableNames.set(t.id, t.name))).catch(() => {})

// =====================================================================
function DiscountModal({ value, coupon, onApply, onClose }: {
  value: { type: 'percent' | 'fixed'; value: number } | null; coupon: string
  onApply: (d: { type: 'percent' | 'fixed'; value: number } | null, coupon: string) => void; onClose: () => void
}) {
  const [type, setType] = useState<'percent' | 'fixed'>(value?.type ?? 'percent')
  const [amount, setAmount] = useState(value?.value ? String(value.value) : '')
  const [code, setCode] = useState(coupon)
  return (
    <Modal title="Order discount & coupon" onClose={onClose} footer={<>
      <button className="btn" onClick={() => onApply(null, '')}>Remove all</button>
      <button className="btn btn-primary" onClick={() => onApply(Number(amount) > 0 ? { type, value: Number(amount) } : null, code.trim().toUpperCase())}>Apply</button>
    </>}>
      <div className="stack">
        <div className="chips">
          <button className={`chip ${type === 'percent' ? 'active' : ''}`} onClick={() => setType('percent')}>Percent %</button>
          <button className={`chip ${type === 'fixed' ? 'active' : ''}`} onClick={() => setType('fixed')}>Fixed amount</button>
        </div>
        <Field label={type === 'percent' ? 'Discount %' : 'Discount amount'} hint="Discounts above the store limit need manager approval">
          <input className="input input-lg" type="number" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="chips">{[5, 10, 15, 20, 25, 50].map((p) => <button key={p} className="chip" onClick={() => { setType('percent'); setAmount(String(p)) }}>{p}%</button>)}</div>
        <Field label="Coupon / voucher code"><input className="input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
      </div>
    </Modal>
  )
}

function RecallModal({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null)
  useEffect(() => { api.get<Order[]>('/pos/orders/active?status=held,open').then(setOrders).catch(() => setOrders([])) }, [])
  return (
    <Modal title="Held & open orders" size="wide" onClose={onClose}>
      {!orders ? <Spinner label="Loading orders…" /> : orders.length === 0 ? <Empty title="No held or open orders">Held sales and open tabs will appear here.</Empty> : (
        <table className="table">
          <thead><tr><th>Order</th><th>Type</th><th>Customer / table</th><th>Created</th><th>Status</th><th className="num">Total</th></tr></thead>
          <tbody>{orders.map((o) => (
            <tr key={o.id} className="clickable" onClick={() => onPick(o.id)}>
              <td className="mono">{o.orderNumber}</td><td>{label(o.orderType)}</td>
              <td>{o.customerName ?? ''}{o.tableId ? ` Table ${tableNames.get(o.tableId) ?? ''}` : ''}</td>
              <td>{dateTime(o.createdAt)}</td><td><StatusBadge status={o.status} /></td><td className="num">{money(o.total)}</td>
            </tr>))}
          </tbody>
        </table>
      )}
    </Modal>
  )
}

export function OpenShiftModal({ onOpened, onClose }: { onOpened: (s: any) => void; onClose: () => void }) {
  const { registers, registerId, setRegisterId, branchId, toast } = useApp()
  const [reg, setReg] = useState(registerId ?? '')
  const [opening, setOpening] = useState('2000')
  const open = async () => {
    try {
      const s = await api.post('/cash/open', { registerId: reg || null, openingBalance: Number(opening), branchId })
      if (reg) setRegisterId(reg)
      toast('Shift opened', 'success')
      onOpened(s)
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Modal title="Open cashier shift" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={open}>Open shift</button></>}>
      <div className="form-grid">
        <Field label="Register / lane">
          <select className="input" value={reg} onChange={(e) => setReg(e.target.value)}>
            <option value="">—</option>
            {registers.filter((r) => !branchId || r.branchId === branchId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <Field label="Opening cash float"><input className="input" type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

function MoreModal({ order, tableId, heldCourses, notes, guests, onClose, onCustomItem, onNote, onReload, onGuests, onPrintBill }: {
  order: Order | null; tableId: string | null; heldCourses: number[]; notes: string; guests: number; onClose: () => void
  onCustomItem: (name: string, price: number, giftCard?: string) => void; onNote: (n: string) => void
  onReload: (id?: string) => void; onGuests: (g: number) => void; onPrintBill: () => void
}) {
  const { toast, can } = useApp()
  const navigate = useNavigate()
  const [view, setView] = useState<string>('menu')
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [note, setNote] = useState(notes)
  const [reason, setReason] = useState('')
  const [detail, setDetail] = useState<OrderDetail | null>(null)
  const [splitQty, setSplitQty] = useState<Record<string, number>>({})
  const [tables, setTables] = useState<any[]>([])
  const [others, setOthers] = useState<Order[]>([])
  const [mergeIds, setMergeIds] = useState<string[]>([])

  useEffect(() => {
    if (view === 'split' && order) api.get<OrderDetail>(`/pos/orders/${order.id}`).then(setDetail)
    if (view === 'transfer') api.get('/dining-tables?pageSize=500').then((r) => setTables(r.items))
    if (view === 'merge') api.get<Order[]>('/pos/orders/active?status=held,open').then((o) => setOthers(o.filter((x) => x.id !== order?.id)))
  }, [view, order])

  const run = async (fn: () => Promise<unknown>, msg: string, reloadId?: string) => {
    try { await fn(); toast(msg, 'success'); onReload(reloadId) } catch (e: any) { toast(e.message, 'error') }
  }

  if (view === 'custom' || view === 'giftcard') return (
    <Modal title={view === 'giftcard' ? 'Sell gift card' : 'Custom item'} onClose={onClose} footer={<button className="btn btn-primary" disabled={!Number(price)}
      onClick={() => onCustomItem(name || 'Custom item', Number(price), view === 'giftcard' ? `GC-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}` : undefined)}>Add</button>}>
      <div className="form-grid">
        {view === 'custom' && <Field label="Description" full><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <Field label="Amount"><input className="input input-lg" type="number" step="0.01" autoFocus={view === 'giftcard'} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
      </div>
      {view === 'giftcard' && <div className="muted small mt">The card is activated with its balance once the sale is paid.</div>}
    </Modal>
  )

  if (view === 'note') return (
    <Modal title="Order note" onClose={onClose} footer={<button className="btn btn-primary" onClick={() => onNote(note)}>Save note</button>}>
      <Field label="Note for kitchen / receipt"><textarea className="input" autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Field label="Guests / covers"><input className="input" type="number" value={guests} onChange={(e) => onGuests(Number(e.target.value))} /></Field>
    </Modal>
  )

  if (view === 'split' && order) return (
    <Modal title="Split check – move items to a new check" size="wide" onClose={onClose} footer={
      <button className="btn btn-primary" disabled={!Object.values(splitQty).some((q) => q > 0)}
        onClick={() => run(() => api.post(`/pos/orders/${order.id}/split`, { lines: Object.entries(splitQty).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity })) }), 'Check split – recall the new check to pay it', order.id)}>
        <Scissors /> Split</button>}>
      {!detail ? <div className="loading" role="status"><div className="spinner" aria-hidden="true" />Loading…</div> : (
        <table className="table"><thead><tr><th>Item</th><th>Seat</th><th className="num">Qty</th><th className="num">Move qty</th></tr></thead>
          <tbody>{detail.items.filter((i) => !i.isVoid).map((i) => (
            <tr key={i.id}><td>{i.name}</td><td>{i.seat ?? ''}</td><td className="num">{i.quantity}</td>
              <td className="num"><input className="input" style={{ width: 80 }} type="number" min={0} max={i.quantity} value={splitQty[i.id] ?? 0}
                onChange={(e) => setSplitQty({ ...splitQty, [i.id]: Math.min(i.quantity, Number(e.target.value)) })} /></td></tr>))}
          </tbody></table>
      )}
      <div className="muted small mt">To split evenly, use multiple payments in the payment screen (split tender).</div>
    </Modal>
  )

  if (view === 'transfer' && order) return (
    <Modal title="Transfer to another table" onClose={onClose}>
      <div className="chips">{tables.filter((t) => t.id !== tableId).map((t) => (
        <button key={t.id} className="chip" disabled={!!t.currentOrderId} onClick={() => run(() => api.post(`/pos/orders/${order.id}/transfer`, { tableId: t.id }), `Moved to ${t.name}`, order.id)}>
          {t.name}{t.currentOrderId ? ' (occupied)' : ''}</button>))}</div>
    </Modal>
  )

  if (view === 'merge' && order) return (
    <Modal title="Merge checks into this order" onClose={onClose} footer={<button className="btn btn-primary" disabled={!mergeIds.length}
      onClick={() => run(() => api.post('/pos/orders/merge', { targetId: order.id, sourceIds: mergeIds }), 'Checks merged', order.id)}><Combine /> Merge</button>}>
      {others.length === 0 ? <div className="empty">No other open checks</div> : others.map((o) => (
        <label key={o.id} className="checkbox" style={{ display: 'flex', padding: 6 }}>
          <input type="checkbox" checked={mergeIds.includes(o.id)} onChange={(e) => setMergeIds(e.target.checked ? [...mergeIds, o.id] : mergeIds.filter((x) => x !== o.id))} />
          {o.orderNumber} · {label(o.orderType)} · {money(o.total)}
        </label>
      ))}
    </Modal>
  )

  if (view === 'void' && order) return (
    <Modal title="Void order" onClose={onClose} footer={<button className="btn btn-danger" disabled={!reason}
      onClick={() => run(() => api.post(`/pos/orders/${order.id}/void`, { reason }), 'Order voided')}><Ban /> Void</button>}>
      <Field label="Reason"><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  )

  const item = (icon: React.ReactNode, text: string, onClick: () => void, disabled = false) => (
    <button className="btn" style={{ minHeight: 76, flexDirection: 'column', gap: 6, whiteSpace: 'normal', textAlign: 'center' }} disabled={disabled} onClick={onClick}>{icon}{text}</button>
  )
  return (
    <Modal title="More actions" onClose={onClose}>
      <div className="grid grid-3" style={{ gap: 8 }}>
        {item(<PackagePlus />, 'Custom item', () => setView('custom'))}
        {item(<Gift />, 'Sell gift card', () => setView('giftcard'))}
        {item(<Send />, 'Order note / covers', () => setView('note'))}
        {item(<Printer />, 'Print bill', onPrintBill, !order)}
        {item(<Scissors />, 'Split check', () => setView('split'), !order)}
        {item(<Combine />, 'Merge checks', () => setView('merge'), !order)}
        {item(<ArrowLeftRight />, 'Transfer table', () => setView('transfer'), !order || !tableId)}
        {heldCourses.map((c) => item(<Flame />, `Fire course ${c}`, () => order && run(() => api.post(`/pos/orders/${order.id}/fire-course/${c}`), `Course ${c} fired`, order.id), !order))}
        {item(<DoorOpen />, 'Open drawer', async () => {
          try { await api.post('/pos/drawer/open'); const ok = await openCashDrawer(); toast(ok ? 'Drawer opened' : 'No drawer connected – logged as no-sale', ok ? 'success' : undefined) } catch (e: any) { toast(e.message, 'error') }
        }, !can('pos.open_drawer') && false)}
        {item(<Ban />, 'Void order', () => setView('void'), !order)}
        {item(<ListRestart />, 'Tables', () => navigate('/tables'))}
      </div>
    </Modal>
  )
}

function ReceiptModal({ detail, onClose }: { detail: OrderDetail; onClose: () => void }) {
  const { settings, user, toast } = useApp()
  const [contact, setContact] = useState(detail.order.customerPhone ?? '')
  const html = receiptHtml(detail, settings, { cashier: user?.fullName })
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Enter') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const sendDigital = async () => {
    const isEmail = contact.includes('@')
    const lines = detail.items.filter((i) => !i.isVoid).map((i) => `${i.quantity} x ${i.name} ${money(i.lineTotal - i.discount)}`).join('\n')
    await api.post('/messages', {
      customerId: detail.order.customerId, orderId: detail.order.id, channel: isEmail ? 'email' : 'sms', recipient: contact,
      subject: `Receipt ${detail.order.orderNumber}`, message: `${settings.business?.name ?? ''} receipt ${detail.order.orderNumber}\n${lines}\nTotal ${money(detail.order.total)}`,
    })
    toast('Digital receipt sent', 'success')
  }
  return (
    <Modal title="Payment successful" onClose={onClose} footer={<>
      <button className="btn btn-lg" onClick={() => printHtml(html)}><Printer aria-hidden="true" /> Print receipt</button>
      <button className="btn btn-primary btn-lg" onClick={onClose}>New sale <span className="kbd">Enter</span></button>
    </>}>
      <div className="stack">
        <div className="success-hero" role="status">
          <div className="tick" aria-hidden="true"><CheckCircle2 /></div>
          <div className="bold text-success">Paid in full · {money(detail.order.total)}</div>
          {detail.order.changeDue > 0
            ? <div className="big">Give change {money(detail.order.changeDue)}</div>
            : <div className="muted">No change due</div>}
          <div className="muted small mono">{detail.order.orderNumber}</div>
        </div>
        {detail.order.loyaltyEarned > 0 && <div className="banner success">Customer earned {detail.order.loyaltyEarned} loyalty points</div>}
        <Field label="Send digital receipt (phone or email)">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" aria-label="Phone or email for digital receipt" value={contact} onChange={(e) => setContact(e.target.value)} />
            <button className="btn" disabled={!contact} onClick={sendDigital}><Send aria-hidden="true" /> Send</button>
          </div>
        </Field>
        <details>
          <summary className="small bold" style={{ cursor: 'pointer', padding: '4px 0' }}>Preview receipt</summary>
          <div className="card card-pad mt" style={{ maxHeight: 260, overflow: 'auto', fontSize: 12 }} dangerouslySetInnerHTML={{ __html: html }} />
        </details>
      </div>
    </Modal>
  )
}
