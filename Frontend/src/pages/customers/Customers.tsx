import { useRef, useState } from 'react'
import { Download, MessageSquare, Upload, Wallet } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, type FieldDef } from '../../components/ResourcePage'
import { Badge, DataTable, Field, Modal, PageHead, Spinner, Stat, StatusBadge, Tabs, useLoad } from '../../components/ui'
import { downloadText, objectsToCsv, parseCsv } from '../../lib/csv'
import { date, dateTime, label, money } from '../../lib/format'

export const customerFields: FieldDef[] = [
  { section: 'Contact', key: 'name', label: 'Name', required: true }, { section: 'Contact', key: 'phone', label: 'Phone' }, { section: 'Contact', key: 'email', label: 'Email' },
  { section: 'Contact', key: 'contactPreference', label: 'Contact preference', type: 'select', options: ['sms', 'email', 'whatsapp', 'none'] },
  { section: 'Contact', key: 'address', label: 'Address', type: 'textarea' },
  { section: 'Loyalty & pricing', key: 'groupId', label: 'Customer group', type: 'lookup', lookup: 'customer-groups' }, { section: 'Loyalty & pricing', key: 'tierId', label: 'Loyalty tier', type: 'lookup', lookup: 'loyalty-tiers' },
  { section: 'Loyalty & pricing', key: 'creditLimit', label: 'Credit limit (account sales)', type: 'money' }, { section: 'Loyalty & pricing', key: 'birthday', label: 'Birthday', type: 'date' },
  { section: 'Loyalty & pricing', key: 'marketingOptIn', label: 'Marketing opt-in', type: 'checkbox' }, { section: 'Loyalty & pricing', key: 'isActive', label: 'Active', type: 'checkbox' },
  { section: 'Notes', key: 'allergies', label: 'Allergies / dietary notes', full: true }, { section: 'Notes', key: 'notes', label: 'Notes', type: 'textarea' },
]

export function CustomersPage() {
  const { toast } = useApp()
  const [tab, setTab] = useState<'customers' | 'feedback' | 'messages'>('customers')
  const [open, setOpen] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <Page>
      <PageHead title="Customers" sub="Profiles, purchase history, account balances, credit limits, feedback and messages">
        <button className="btn" onClick={async () => downloadText('customers.csv', objectsToCsv(await api.get('/data/export/customers')))}><Download /> Export</button>
        <button className="btn" onClick={() => fileRef.current?.click()}><Upload /> Import</button>
        <input ref={fileRef} type="file" accept=".csv" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''
          if (!f) return
          const r = await api.post('/data/import/customers', parseCsv(await f.text()))
          toast(`Imported ${r.created} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} errors` : ''}`, r.errors.length ? 'error' : 'success'); setTick((t) => t + 1)
        }} />
      </PageHead>
      <Tabs tabs={[{ id: 'customers', label: 'Customers' }, { id: 'feedback', label: 'Feedback & complaints' }, { id: 'messages', label: 'Messages sent' }]} value={tab} onChange={setTab} />
      {tab === 'customers' && (
        <ResourcePage key={tick} embedded title="Customers" endpoint="customers" permission="pos.sell" defaults={{ isActive: true, creditLimit: 0, contactPreference: 'sms' }}
          fields={customerFields} onRowClick={(c) => setOpen(c.id)}
          columns={[col.text('name', 'Name'), col.text('phone', 'Phone'), col.text('email', 'Email'), col.lookup('groupId', 'Group', 'customer-groups'),
            col.lookup('tierId', 'Tier', 'loyalty-tiers'), col.num('loyaltyPoints', 'Points'), col.money('storeCredit', 'Store credit'),
            { key: 'accountBalance', header: 'Owes', num: true, render: (c: any) => c.accountBalance > 0 ? <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{money(c.accountBalance)}</span> : money(0) }]} />
      )}
      {tab === 'feedback' && (
        <ResourcePage embedded title="Feedback" endpoint="feedback" permission="pos.sell" defaults={{ entryType: 'feedback', status: 'open' }}
          columns={[col.dateTime('createdAt', 'Date'), col.label('entryType', 'Type'), col.lookup('customerId', 'Customer', 'customers'),
            { key: 'rating', header: 'Rating', render: (f: any) => f.rating ? '★'.repeat(f.rating) : '' }, col.text('message', 'Message'), col.status('status', 'Status'), col.text('resolution', 'Resolution')]}
          fields={[{ key: 'entryType', label: 'Type', type: 'select', options: ['feedback', 'complaint', 'compliment'], required: true },
            { key: 'customerId', label: 'Customer', type: 'lookup', lookup: 'customers' }, { key: 'rating', label: 'Rating (1-5)', type: 'number' },
            { key: 'status', label: 'Status', type: 'select', options: ['open', 'in_progress', 'resolved'], required: true },
            { key: 'message', label: 'Message', type: 'textarea', required: true }, { key: 'resolution', label: 'Resolution', type: 'textarea' }]} />
      )}
      {tab === 'messages' && (
        <ResourcePage embedded readOnly title="Messages" endpoint="notifications" columns={[col.dateTime('createdAt', 'Date'), col.label('channel', 'Channel'),
          col.text('recipient', 'To'), col.text('subject', 'Subject'), col.text('message', 'Message'), col.status('status', 'Status')]} />
      )}
      {open && <CustomerDetail id={open} onClose={() => { setOpen(null); setTick((t) => t + 1) }} />}
    </Page>
  )
}

function CustomerDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { toast, can } = useApp()
  const { data, loading, reload } = useLoad(() => api.get(`/customer-accounts/${id}/summary`), [id])
  const [tab, setTab] = useState<'orders' | 'ledger' | 'favourites' | 'feedback'>('orders')
  const [action, setAction] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [text, setText] = useState('')

  const run = async () => {
    try {
      if (action === 'payment') await api.post(`/customer-accounts/${id}/payment`, { amount: Number(amount), method })
      if (action === 'credit') await api.post(`/customer-accounts/${id}/store-credit`, { amount: Number(amount), notes: text })
      if (action === 'points') await api.post(`/customer-accounts/${id}/loyalty`, { points: Number(amount), reason: text })
      if (action === 'message') await api.post('/messages', { customerId: id, channel: data.customer.contactPreference === 'email' ? 'email' : 'sms', recipient: data.customer.phone ?? data.customer.email, subject: 'Message', message: text })
      toast('Done', 'success'); setAction(null); setAmount(''); setText(''); reload()
    } catch (e: any) { toast(e.message, 'error') }
  }

  if (loading || !data) return <Modal title="Customer" onClose={onClose}><Spinner /></Modal>
  const c = data.customer
  return (
    <Modal title={c.name} size="xwide" onClose={onClose} footer={<>
      <button className="btn" onClick={() => setAction('message')}><MessageSquare /> Message</button>
      {can('customers.manage') && <button className="btn" onClick={() => setAction('credit')}>Add store credit</button>}
      <button className="btn" onClick={() => setAction('points')}>Adjust points</button>
      <button className="btn btn-primary" onClick={() => setAction('payment')} disabled={c.accountBalance <= 0}><Wallet /> Receive account payment</button>
    </>}>
      <div className="row mb muted">{[c.phone, c.email, c.address].filter(Boolean).join(' · ')} {data.group && <Badge>{data.group.name}</Badge>} {data.tier && <Badge tone="info">{data.tier.name}</Badge>}
        {c.allergies && <Badge tone="danger">⚠ {c.allergies}</Badge>} {c.birthday && <span>🎂 {date(c.birthday)}</span>}</div>
      <div className="grid grid-4 mb">
        <Stat label="Lifetime value" value={money(data.lifetimeValue)} sub={`${data.visits} visits`} />
        <Stat label="Loyalty points" value={c.loyaltyPoints} sub={data.tier?.benefits} />
        <Stat label="Account balance" value={money(c.accountBalance)} sub={`limit ${money(c.creditLimit)}`} />
        <Stat label="Store credit" value={money(c.storeCredit)} sub={data.giftCards.length ? `${data.giftCards.length} gift card(s)` : undefined} />
      </div>
      <Tabs tabs={[{ id: 'orders', label: 'Purchase history' }, { id: 'ledger', label: 'Account ledger' }, { id: 'favourites', label: 'Favourites' }, { id: 'feedback', label: 'Feedback' }]} value={tab} onChange={setTab} />
      {tab === 'orders' && <DataTable rows={data.orders} columns={[
        { key: 'orderNumber', header: 'Order', render: (o: any) => <span className="mono">{o.orderNumber}</span> }, { key: 'createdAt', header: 'Date', render: (o: any) => dateTime(o.createdAt) },
        { key: 'orderType', header: 'Type', render: (o: any) => label(o.orderType) }, { key: 'status', header: 'Status', render: (o: any) => <StatusBadge status={o.status} /> },
        { key: 'loyaltyEarned', header: 'Points', num: true }, { key: 'total', header: 'Total', num: true, render: (o: any) => money(o.total) }]} />}
      {tab === 'ledger' && <DataTable rows={data.ledger} empty="No account activity" columns={[
        { key: 'createdAt', header: 'Date', render: (l: any) => dateTime(l.createdAt) }, { key: 'entryType', header: 'Type', render: (l: any) => label(l.entryType) },
        { key: 'reference', header: 'Reference' }, { key: 'amount', header: 'Amount', num: true, render: (l: any) => money(l.amount) }, { key: 'balanceAfter', header: 'Balance', num: true, render: (l: any) => money(l.balanceAfter) }]} />}
      {tab === 'favourites' && <DataTable rows={data.favourites.map((f: any) => ({ ...f, id: f.name }))} columns={[{ key: 'name', header: 'Product' }, { key: 'qty', header: 'Bought', num: true }]} />}
      {tab === 'feedback' && <DataTable rows={data.feedback} empty="No feedback" columns={[
        { key: 'createdAt', header: 'Date', render: (f: any) => date(f.createdAt) }, { key: 'entryType', header: 'Type', render: (f: any) => label(f.entryType) },
        { key: 'message', header: 'Message' }, { key: 'status', header: 'Status', render: (f: any) => <StatusBadge status={f.status} /> }]} />}
      {action && (
        <Modal title={action === 'payment' ? 'Account payment' : action === 'credit' ? 'Add store credit' : action === 'points' ? 'Adjust loyalty points' : 'Send message'} onClose={() => setAction(null)}
          footer={<button className="btn btn-primary" onClick={run}>Save</button>}>
          <div className="form-grid">
            {action !== 'message' && <Field label={action === 'points' ? 'Points (+/−)' : 'Amount'}><input className="input" type="number" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>}
            {action === 'payment' && <Field label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{['cash', 'card', 'bank_transfer', 'cheque'].map((m) => <option key={m} value={m}>{label(m)}</option>)}</select></Field>}
            {action !== 'payment' && <Field label={action === 'message' ? 'Message' : 'Reason'} full><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} /></Field>}
          </div>
        </Modal>
      )}
    </Modal>
  )
}
