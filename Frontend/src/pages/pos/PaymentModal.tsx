import { useEffect, useMemo, useRef, useState } from 'react'
import { Banknote, CreditCard, Gift, Smartphone, Star, Trash2, Wallet, FileText, BookUser } from 'lucide-react'
import { api } from '../../api/client'
import type { Customer } from '../../api/types'
import { Badge, Empty, Field, Modal } from '../../components/ui'
import { money, round2 } from '../../lib/format'

export interface PaymentLine { method: string; amount: number; tendered?: number; reference?: string }

const METHODS = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'wallet', label: 'Digital wallet', icon: Smartphone },
  { id: 'gift_card', label: 'Gift card', icon: Gift, needsRef: true },
  { id: 'store_credit', label: 'Store credit', icon: Wallet, needsCustomer: true },
  { id: 'account', label: 'On account', icon: BookUser, needsCustomer: true },
  { id: 'loyalty', label: 'Points', icon: Star, needsCustomer: true },
  { id: 'credit_note', label: 'Credit note', icon: FileText, needsRef: true },
]

/** Split tender: any mix of cash, card, wallet, gift card, store credit, account, loyalty points and credit notes. */
export function PaymentModal({ total, alreadyPaid, customer, pointValue, allowTip, onPay, onClose }: {
  total: number; alreadyPaid: number; customer: Customer | null; pointValue: number; allowTip: boolean
  onPay: (payments: PaymentLine[], tip: number) => Promise<void>; onClose: () => void
}) {
  const [tip, setTip] = useState(0)
  const [lines, setLines] = useState<PaymentLine[]>([])
  const [method, setMethod] = useState('cash')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const amountRef = useRef<HTMLInputElement>(null)

  const due = round2(total + tip - alreadyPaid)
  const paid = round2(lines.reduce((s, l) => s + l.amount, 0))
  const remaining = round2(due - paid)
  const change = remaining < 0 ? -remaining : 0

  useEffect(() => { setAmount(remaining > 0 ? remaining.toFixed(2) : ''); amountRef.current?.select() }, [remaining, method])

  const m = METHODS.find((x) => x.id === method)!
  const quickCash = useMemo(() => {
    if (remaining <= 0) return []
    const r = remaining
    // Exact amount plus the next round-ups a customer is likely to hand over in rupee notes
    const up = (step: number) => Math.ceil(r / step) * step
    const set = new Set([r, Math.ceil(r), up(10), up(50), up(100), up(200), up(500), up(2000)])
    return [...set].filter((v) => v >= r).sort((a, b) => a - b).slice(0, 6)
  }, [remaining])

  const checkRef = async () => {
    setInfo('')
    try {
      if (method === 'gift_card' && reference) {
        const g = await api.get(`/customer-accounts/gift-cards/${encodeURIComponent(reference)}`)
        setInfo(`Balance ${money(g.balance)}${g.isActive ? '' : ' (inactive)'}`)
      }
      if (method === 'credit_note' && reference) {
        const n = await api.get(`/returns/credit-notes/${encodeURIComponent(reference)}`)
        setInfo(`Balance ${money(n.balance)} · ${n.status}`)
      }
    } catch (e: any) { setInfo(e.message) }
  }

  const add = (value?: number) => {
    setError('')
    const v = round2(value ?? Number(amount))
    if (!(v > 0)) return
    if (m.needsCustomer && !customer) { setError('Select a customer first'); return }
    if (m.needsRef && !reference) { setError('Enter the card / note number'); return }
    if (method !== 'cash' && v > remaining + 0.001) { setError('Only cash can be more than the amount due'); return }
    if (method === 'store_credit' && customer && v > customer.storeCredit) { setError(`Store credit available ${money(customer.storeCredit)}`); return }
    if (method === 'loyalty' && customer && v > customer.loyaltyPoints * pointValue) { setError(`Points worth ${money(customer.loyaltyPoints * pointValue)}`); return }
    if (method === 'account' && customer && customer.accountBalance + v > customer.creditLimit) { setError(`Credit available ${money(customer.creditLimit - customer.accountBalance)}`); return }
    setLines((ls) => [...ls, { method, amount: v, tendered: method === 'cash' ? v : undefined, reference: reference || undefined }])
    setReference(''); setInfo('')
  }

  const complete = async () => {
    setBusy(true); setError('')
    try { await onPay(lines, tip) } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F4' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); if (remaining <= 0 && !busy) complete() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  return (
    <Modal title="Take payment" size="wide" persistent onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Back</button>
      <button className="btn btn-primary btn-lg" disabled={busy || remaining > 0} onClick={complete}>
        {busy ? 'Processing payment…' : remaining > 0 ? `Add ${money(remaining)} more to complete` : change > 0 ? `Complete sale · change ${money(change)}` : 'Complete sale'} {!busy && remaining <= 0 && <span className="kbd">F4</span>}
      </button>
    </>}>
      <div className="grid grid-2">
        <div className="stack">
          <div className="card card-pad">
            <div className="row between"><span className="muted">Total</span><span className="bold">{money(total)}</span></div>
            {alreadyPaid > 0 && <div className="row between"><span className="muted">Already paid</span><span>{money(alreadyPaid)}</span></div>}
            {allowTip && (
              <div className="row between mt">
                <span className="muted">Tip</span>
                <div className="row">
                  {[0, 0.1, 0.15, 0.2].map((p) => <button key={p} className={`chip ${tip === round2(total * p) ? 'active' : ''}`} onClick={() => setTip(round2(total * p))}>{p === 0 ? 'None' : `${p * 100}%`}</button>)}
                  <input className="input" style={{ width: 90 }} type="number" step="0.01" value={tip || ''} onChange={(e) => setTip(Number(e.target.value) || 0)} />
                </div>
              </div>
            )}
            <hr />
            <div className="pay-summary" aria-live="polite">
              <div className="remaining">
                <span style={{ fontSize: 17, fontWeight: 700 }}>{remaining > 0 ? 'Remaining' : change > 0 ? 'Change due' : 'Paid in full'}</span>
                <span style={{ color: remaining > 0 ? 'var(--text)' : 'var(--success)' }}>{money(remaining > 0 ? remaining : change)}</span>
              </div>
              {remaining <= 0 && <Badge tone="success" icon>{change > 0 ? 'Ready – give change' : 'Ready to complete'}</Badge>}
            </div>
          </div>
          <div className="card">
            {lines.length === 0 ? <Empty title="No payments added yet">Choose a method and amount on the right.</Empty> : lines.map((l, i) => (
              <div key={i} className="cart-line" style={{ cursor: 'default' }}>
                <div><div className="bold">{METHODS.find((x) => x.id === l.method)?.label}</div>{l.reference && <div className="meta mono">{l.reference}</div>}</div>
                <div className="row">
                  <span className="amount">{money(l.amount)}</span>
                  <button className="btn btn-ghost btn-sm icon-btn" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></button>
                </div>
              </div>
            ))}
          </div>
          {customer && (
            <div className="muted small">
              {customer.name}: {customer.loyaltyPoints} pts ({money(customer.loyaltyPoints * pointValue)}) · store credit {money(customer.storeCredit)} · account {money(customer.accountBalance)} / {money(customer.creditLimit)}
            </div>
          )}
        </div>
        <div className="stack">
          <div className="pay-methods" role="radiogroup" aria-label="Payment method">
            {METHODS.map((x) => (
              <button key={x.id} role="radio" aria-checked={method === x.id} className={`btn ${method === x.id ? 'btn-primary' : ''}`}
                disabled={x.needsCustomer && !customer} title={x.needsCustomer && !customer ? 'Add a customer to use this method' : undefined} onClick={() => setMethod(x.id)}>
                <x.icon aria-hidden="true" /> {x.label}
              </button>
            ))}
          </div>
          {m.needsRef && (
            <Field label={method === 'gift_card' ? 'Gift card code' : 'Credit note number'} hint={info}>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input mono" value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} />
                <button className="btn" onClick={checkRef}>Check</button>
              </div>
            </Field>
          )}
          {(method === 'card' || method === 'wallet') && (
            <Field label="Terminal approval / reference (optional)">
              <input className="input mono" value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          )}
          <Field label="Amount">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input ref={amountRef} className="input input-lg" type="number" step="0.01" value={amount}
                onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
              <button className="btn btn-primary btn-lg" onClick={() => add()} disabled={remaining <= 0}>Add</button>
            </div>
          </Field>
          {method === 'cash' && quickCash.length > 0 && (
            <div className="chips" role="group" aria-label="Quick cash amounts">{quickCash.map((v) => <button key={v} className="chip" style={{ minHeight: 48, fontSize: 16 }} onClick={() => add(v)}>{money(v)}</button>)}</div>
          )}
          {error && <div className="banner danger" role="alert">{error}</div>}
        </div>
      </div>
    </Modal>
  )
}
