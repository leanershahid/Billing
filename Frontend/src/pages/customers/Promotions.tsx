import { useState } from 'react'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { Badge, PageHead, Tabs } from '../../components/ui'
import { label, money } from '../../lib/format'

const PROMO_HELP: Record<string, string> = {
  percent_off: 'X% off matching products/categories',
  fixed_off: 'Fixed amount off each matching unit',
  multi_buy: 'Buy N for a set price (e.g. 3 for ₹50) – set Buy qty & Bundle price',
  bogo: 'Buy X get Y at Discount % off (100 = free)',
  mix_match: 'Any N of the selected items for Bundle price',
  bundle: 'All selected products together for Bundle price',
}

export function PromotionsPage() {
  const [tab, setTab] = useState<'promotions' | 'coupons'>('promotions')
  return (
    <Page>
      <PageHead title="Promotions & coupons" sub="Applied automatically at the POS and online – by product, category, customer group, date, time and location" />
      <Tabs tabs={[{ id: 'promotions', label: 'Promotions' }, { id: 'coupons', label: 'Coupons & vouchers' }]} value={tab} onChange={setTab} />
      {tab === 'promotions' && (
        <ResourcePage embedded title="Promotions" endpoint="promotions" permission="promotions.manage"
          defaults={{ promoType: 'percent_off', buyQty: 1, getQty: 0, discountValue: 10, productIds: [], categoryIds: [], branchIds: [], daysOfWeek: [], isActive: true, priority: 0 }}
          columns={[col.text('name', 'Promotion'), { key: 'promoType', header: 'Type', render: (p: any) => <Badge tone="info">{label(p.promoType)}</Badge> },
            { key: 'rule', header: 'Rule', render: (p: any) => describe(p) },
            { key: 'scope', header: 'Applies to', render: (p: any) => `${p.productIds.length} products · ${p.categoryIds.length} categories${p.customerGroupId ? ' · group only' : ''}${p.membersOnly ? ' · members' : ''}` },
            col.dateTime('startAt', 'Starts'), col.dateTime('endAt', 'Ends'), col.bool('isActive', 'Active')]}
          fields={[
            { key: 'name', label: 'Name', required: true },
            { key: 'promoType', label: 'Type', type: 'select', options: Object.keys(PROMO_HELP), required: true, hint: Object.entries(PROMO_HELP).map(([k, v]) => `${label(k)}: ${v}`).join(' · ') },
            { key: 'discountValue', label: 'Discount value (% or amount)', type: 'number' }, { key: 'bundlePrice', label: 'Bundle / multi-buy price', type: 'money' },
            { key: 'buyQty', label: 'Buy qty', type: 'number' }, { key: 'getQty', label: 'Get qty (BOGO)', type: 'number' },
            { key: 'productIds', label: 'Products', type: 'multilookup', lookup: 'products' }, { key: 'categoryIds', label: 'Categories', type: 'multilookup', lookup: 'categories' },
            { key: 'customerGroupId', label: 'Customer group only', type: 'lookup', lookup: 'customer-groups' }, { key: 'membersOnly', label: 'Members (with customer) only', type: 'checkbox' },
            { key: 'branchIds', label: 'Locations (blank = all)', type: 'multilookup', lookup: 'branches' },
            { key: 'startAt', label: 'Start', type: 'datetime' }, { key: 'endAt', label: 'End', type: 'datetime' },
            { key: 'daysOfWeek', label: 'Days of week (0=Sun … 6=Sat)', type: 'intlist', placeholder: 'e.g. 1, 2, 3 for Mon–Wed' },
            { key: 'startTime', label: 'Daily from (happy hour)', type: 'time' }, { key: 'endTime', label: 'Daily until', type: 'time' },
            { key: 'priority', label: 'Priority (higher first)', type: 'number' }, { key: 'isActive', label: 'Active', type: 'checkbox' },
          ]} />
      )}
      {tab === 'coupons' && (
        <ResourcePage embedded title="Coupons" endpoint="coupons" permission="promotions.manage" defaults={{ discountType: 'percent', value: 10, minSpend: 0, usedCount: 0, isActive: true }}
          columns={[{ key: 'code', header: 'Code', render: (c: any) => <span className="mono bold">{c.code}</span> }, col.text('description', 'Description'),
            { key: 'value', header: 'Value', render: (c: any) => c.discountType === 'percent' ? `${c.value}%` : money(c.value) }, col.money('minSpend', 'Min spend'),
            { key: 'uses', header: 'Used', render: (c: any) => `${c.usedCount}${c.maxUses ? ` / ${c.maxUses}` : ''}` }, col.dateTime('validTo', 'Valid to'), col.bool('isActive', 'Active')]}
          fields={[{ key: 'code', label: 'Code', required: true }, { key: 'description', label: 'Description' },
            { key: 'discountType', label: 'Type', type: 'select', options: ['percent', 'fixed'], required: true }, { key: 'value', label: 'Value', type: 'number', required: true },
            { key: 'minSpend', label: 'Minimum spend', type: 'money' }, { key: 'maxUses', label: 'Max uses', type: 'number' },
            { key: 'validFrom', label: 'Valid from', type: 'datetime' }, { key: 'validTo', label: 'Valid to', type: 'datetime' },
            { key: 'customerGroupId', label: 'Customer group only', type: 'lookup', lookup: 'customer-groups' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
      )}
    </Page>
  )
}

function describe(p: any) {
  switch (p.promoType) {
    case 'percent_off': return `${p.discountValue}% off`
    case 'fixed_off': return `${money(p.discountValue)} off each`
    case 'multi_buy': return `${p.buyQty} for ${money(p.bundlePrice)}`
    case 'bogo': return `Buy ${p.buyQty} get ${p.getQty} ${p.discountValue >= 100 ? 'free' : `${p.discountValue}% off`}`
    case 'mix_match': return `Any ${p.buyQty} for ${money(p.bundlePrice)}`
    case 'bundle': return `Bundle for ${money(p.bundlePrice)}`
    default: return ''
  }
}
