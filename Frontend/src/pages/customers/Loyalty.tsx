import { useState } from 'react'
import { Gift, RefreshCcw } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { Field, Modal, PageHead, Tabs } from '../../components/ui'
import { money } from '../../lib/format'

export function LoyaltyPage() {
  const { toast } = useApp()
  const [tab, setTab] = useState<'cards' | 'tiers' | 'groups'>('cards')
  const [issuing, setIssuing] = useState(false)
  const [amount, setAmount] = useState('500')
  const [code, setCode] = useState('')
  const [tick, setTick] = useState(0)
  const issue = async () => {
    try {
      const g = await api.post('/customer-accounts/gift-cards/issue', { amount: Number(amount), code: code || undefined })
      toast(`Gift card ${g.code} issued for ${money(g.balance)}`, 'success'); setIssuing(false); setTick((t) => t + 1)
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Page>
      <PageHead title="Loyalty & gift cards" sub="Points, tiers, customer groups (member / wholesale / staff pricing) and gift cards">
        {tab === 'cards' && <button className="btn btn-primary" onClick={() => setIssuing(true)}><Gift /> Issue gift card</button>}
      </PageHead>
      <Tabs tabs={[{ id: 'cards', label: 'Gift cards' }, { id: 'tiers', label: 'Loyalty tiers' }, { id: 'groups', label: 'Customer groups' }]} value={tab} onChange={setTab} />
      {tab === 'cards' && (
        <ResourcePage key={tick} embedded title="Gift cards" endpoint="gift-cards" permission="customers.manage" defaults={{ isActive: true }}
          columns={[{ key: 'code', header: 'Code', render: (g: any) => <span className="mono">{g.code}</span> }, col.lookup('customerId', 'Customer', 'customers'),
            col.money('initialBalance', 'Issued'), col.money('balance', 'Balance'), col.date('expiresAt', 'Expires'), col.bool('isActive', 'Active')]}
          rowActions={(g, reload) => <button className="btn btn-sm" title="Reload" onClick={async () => {
            const v = window.prompt('Reload amount', '500'); if (!v) return
            await api.post(`/customer-accounts/gift-cards/${g.code}/reload`, { amount: Number(v) }); reload()
          }}><RefreshCcw /></button>}
          fields={[{ key: 'code', label: 'Code', required: true }, { key: 'initialBalance', label: 'Initial balance', type: 'money', required: true }, { key: 'balance', label: 'Balance', type: 'money', required: true },
            { key: 'customerId', label: 'Customer', type: 'lookup', lookup: 'customers' }, { key: 'expiresAt', label: 'Expires', type: 'date' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
      )}
      {tab === 'tiers' && (
        <ResourcePage embedded title="Tiers" endpoint="loyalty-tiers" permission="customers.manage" defaults={{ minPoints: 0, pointsMultiplier: 1 }}
          columns={[col.text('name', 'Tier'), col.num('minPoints', 'From points'), col.num('pointsMultiplier', 'Earn multiplier'), col.text('benefits', 'Benefits')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'minPoints', label: 'Minimum points', type: 'number' }, { key: 'pointsMultiplier', label: 'Points multiplier', type: 'number' }, { key: 'benefits', label: 'Benefits', type: 'textarea' }]} />
      )}
      {tab === 'groups' && (
        <ResourcePage embedded title="Groups" endpoint="customer-groups" permission="customers.manage" defaults={{ discountPercent: 0 }}
          columns={[col.text('name', 'Group'), col.num('discountPercent', 'Auto discount %'), col.text('description', 'Description')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'discountPercent', label: 'Automatic discount %', type: 'number' }, { key: 'description', label: 'Description', type: 'textarea' }]} />
      )}
      {issuing && (
        <Modal title="Issue gift card" onClose={() => setIssuing(false)} footer={<button className="btn btn-primary" onClick={issue}>Issue</button>}>
          <div className="form-grid">
            <Field label="Amount"><input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Code (blank = auto)"><input className="input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
          </div>
          <p className="muted small mt">To sell a gift card to a customer, use POS → More → Sell gift card so the payment is recorded.</p>
        </Modal>
      )}
    </Page>
  )
}
