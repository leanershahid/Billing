import { useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { api } from '../api/client'
import type { Customer } from '../api/types'
import { useApp } from '../app/AppContext'
import { money } from '../lib/format'
import { Field, Modal, SearchInput } from './ui'

/** Find a customer by name / phone / email, or create one on the spot. */
export function CustomerPicker({ onPick, onClose }: { onPick: (c: Customer | null) => void; onClose: () => void }) {
  const { toast } = useApp()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Customer[]>([])
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', email: '' })

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return }
    const t = setTimeout(() => api.get<Customer[]>(`/customer-accounts/lookup?q=${encodeURIComponent(q)}`).then(setResults).catch(() => {}), 200)
    return () => clearTimeout(t)
  }, [q])

  const create = async () => {
    try {
      const c = await api.post<Customer>('/customers', { ...form, isActive: true, contactPreference: form.phone ? 'sms' : 'email' })
      onPick(c)
    } catch (e: any) { toast(e.message, 'error') }
  }

  return (
    <Modal title="Customer" onClose={onClose} footer={<>
      <button className="btn" onClick={() => onPick(null)}>No customer</button>
      {creating ? <button className="btn btn-primary" disabled={!form.name} onClick={create}>Create & select</button>
        : <button className="btn" onClick={() => { setCreating(true); setForm({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' }) }}><UserPlus /> New customer</button>}
    </>}>
      {creating ? (
        <div className="form-grid">
          <Field label="Name *" full><input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        </div>
      ) : (
        <div className="stack">
          <SearchInput value={q} onChange={setQ} placeholder="Name, phone or email" autoFocus />
          <div className="card">
            {results.length === 0 ? <div className="empty">Type at least 2 characters to search.</div> : results.map((c) => (
              <div key={c.id} className="cart-line" onClick={() => onPick(c)}>
                <div>
                  <div className="bold">{c.name}</div>
                  <div className="meta">{[c.phone, c.email].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="right small">
                  <div>{c.loyaltyPoints} pts</div>
                  {c.accountBalance > 0 && <div className="muted">owes {money(c.accountBalance)}</div>}
                  {c.storeCredit > 0 && <div className="muted">credit {money(c.storeCredit)}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
