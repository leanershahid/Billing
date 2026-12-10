import { useRef, useState } from 'react'
import { Download, Layers, Upload } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, type FieldDef } from '../../components/ResourcePage'
import { Badge, Modal, PageHead, Tabs } from '../../components/ui'
import { downloadText, objectsToCsv, parseCsv } from '../../lib/csv'
import { label, money } from '../../lib/format'

export const PRODUCT_TYPES = ['stocked', 'ingredient', 'prepared', 'made_to_order', 'non_stock', 'service']

export const productFields: FieldDef[] = [
  { section: 'Basics', key: 'name', label: 'Name', required: true },
  { section: 'Basics', key: 'productType', label: 'Type', type: 'select', options: PRODUCT_TYPES, required: true, hint: 'Prepared = baked ahead (finished stock) · Made to order = recipe deducted on sale' },
  { section: 'Basics', key: 'categoryId', label: 'Category', type: 'lookup', lookup: 'categories' },
  { section: 'Basics', key: 'unitId', label: 'Unit', type: 'lookup', lookup: 'units' },
  { section: 'Basics', key: 'isActive', label: 'Active', type: 'checkbox' },
  { section: 'Basics', key: 'availableOnline', label: 'Available online', type: 'checkbox' },
  { section: 'Price & tax', key: 'price', label: 'Price', type: 'money', required: true },
  { section: 'Price & tax', key: 'memberPrice', label: 'Member price', type: 'money' },
  { section: 'Price & tax', key: 'cost', label: 'Cost', type: 'money' },
  { section: 'Price & tax', key: 'taxRateId', label: 'Tax rate', type: 'lookup', lookup: 'tax-rates' },
  { section: 'Codes', key: 'sku', label: 'SKU' },
  { section: 'Codes', key: 'barcode', label: 'Barcode' },
  { section: 'Codes', key: 'pluCode', label: 'PLU code', hint: 'Produce / variable-weight items' },
  { section: 'Selling rules', key: 'isWeighed', label: 'Sold by weight (scale)', type: 'checkbox' },
  { section: 'Selling rules', key: 'soldOut', label: 'Sold out', type: 'checkbox' },
  { section: 'Selling rules', key: 'isAgeRestricted', label: 'Age restricted', type: 'checkbox' },
  { section: 'Selling rules', key: 'minAge', label: 'Minimum age', type: 'number' },
  { section: 'Selling rules', key: 'dailyLimit', label: 'Daily production / sale limit', type: 'number' },
  { section: 'Selling rules', key: 'kitchenStationId', label: 'Kitchen station', type: 'lookup', lookup: 'kitchen-stations' },
  { section: 'Stock & purchasing', key: 'reorderLevel', label: 'Reorder level', type: 'number' },
  { section: 'Stock & purchasing', key: 'reorderQty', label: 'Reorder qty', type: 'number' },
  { section: 'Stock & purchasing', key: 'preferredSupplierId', label: 'Preferred supplier', type: 'lookup', lookup: 'suppliers' },
  { section: 'Stock & purchasing', key: 'shelfLifeDays', label: 'Shelf life (days)', type: 'number' },
  { section: 'Stock & purchasing', key: 'trackBatches', label: 'Track batches / lots', type: 'checkbox' },
  { section: 'Stock & purchasing', key: 'trackExpiry', label: 'Track expiry dates', type: 'checkbox' },
  { section: 'Labels & description', key: 'allergens', label: 'Allergens', placeholder: 'Gluten, Milk, Egg' },
  { section: 'Labels & description', key: 'imageUrl', label: 'Image URL' },
  { section: 'Labels & description', key: 'ingredientsText', label: 'Ingredients (for labels)', type: 'textarea' },
  { section: 'Labels & description', key: 'description', label: 'Description', type: 'textarea' },
]

export function ProductsPage() {
  const { toast } = useApp()
  const [tab, setTab] = useState<'products' | 'categories' | 'modifiers' | 'units'>('products')
  const [type, setType] = useState('')
  const [options, setOptions] = useState<any | null>(null)
  const [tick, setTick] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  const exportCsv = async (entity: string) => {
    const rows = await api.get<any[]>(`/data/export/${entity}`)
    downloadText(`${entity}.csv`, objectsToCsv(rows))
  }
  const importCsv = async (file: File) => {
    const rows = parseCsv(await file.text())
    const r = await api.post(`/data/import/products`, rows)
    toast(`Imported: ${r.created} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} errors` : ''}`, r.errors.length ? 'error' : 'success')
    if (r.errors.length) console.warn(r.errors)
    setTick((t) => t + 1)
  }

  return (
    <Page>
      <PageHead title="Products" sub="Catalogue, categories, variants, packs, modifiers and units">
        <button className="btn" onClick={() => exportCsv('products')}><Download /> Export CSV</button>
        <button className="btn" onClick={() => fileRef.current?.click()}><Upload /> Import CSV</button>
        <input ref={fileRef} type="file" accept=".csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = '' }} />
      </PageHead>
      <Tabs tabs={[{ id: 'products', label: 'Products' }, { id: 'categories', label: 'Categories' }, { id: 'modifiers', label: 'Modifiers & add-ons' }, { id: 'units', label: 'Units' }]} value={tab} onChange={setTab} />
      {tab === 'products' && (
        <>
          <div className="chips mb">
            <button className={`chip ${!type ? 'active' : ''}`} onClick={() => setType('')}>All</button>
            {PRODUCT_TYPES.map((t) => <button key={t} className={`chip ${type === t ? 'active' : ''}`} onClick={() => setType(t)}>{label(t)}</button>)}
          </div>
          <ResourcePage key={tick} embedded title="Products" endpoint="products" permission="inventory.manage" filters={{ productType: type || undefined }}
            defaults={{ productType: 'stocked', price: 0, cost: 0, isActive: true, availableOnline: true, reorderLevel: 0, reorderQty: 0 }}
            fields={productFields}
            rowActions={(r) => <button className="btn btn-sm" title="Variants, packs & modifiers" onClick={() => setOptions(r)}><Layers /></button>}
            columns={[
              { key: 'name', header: 'Name', render: (p: any) => <><b>{p.name}</b>{!p.isActive && <> <Badge tone="neutral">inactive</Badge></>}{p.soldOut && <> <Badge tone="danger">sold out</Badge></>}</> },
              { key: 'sku', header: 'SKU', render: (p: any) => <span className="mono">{p.sku}</span> }, { key: 'barcode', header: 'Barcode / PLU', render: (p: any) => <span className="mono">{p.barcode ?? p.pluCode ?? ''}</span> },
              col.lookup('categoryId', 'Category', 'categories'), col.label('productType', 'Type'),
              col.money('price', 'Price'), col.money('cost', 'Cost'),
              { key: 'margin', header: 'Margin', num: true, render: (p: any) => p.price > 0 ? `${Math.round((p.price - p.cost) / p.price * 100)}%` : '' },
              { key: 'flags', header: '', render: (p: any) => <div className="row" style={{ gap: 4 }}>
                {p.isWeighed && <Badge tone="info">kg</Badge>}{p.isAgeRestricted && <Badge tone="warning">{p.minAge ?? 18}+</Badge>}
                {p.trackExpiry && <Badge tone="neutral">expiry</Badge>}</div> },
            ]} />
        </>
      )}
      {tab === 'categories' && (
        <ResourcePage embedded title="Categories" endpoint="categories" permission="inventory.manage" defaults={{ sortOrder: 0, isActive: true }}
          columns={[col.text('name', 'Name'), col.lookup('parentId', 'Parent', 'categories'), col.lookup('kitchenStationId', 'Kitchen station', 'kitchen-stations'),
            { key: 'color', header: 'Colour', render: (c: any) => <span style={{ display: 'inline-block', width: 22, height: 14, borderRadius: 4, background: c.color }} /> }, col.num('sortOrder', 'Order')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'parentId', label: 'Parent', type: 'lookup', lookup: 'categories' },
            { key: 'kitchenStationId', label: 'Route to kitchen station', type: 'lookup', lookup: 'kitchen-stations' }, { key: 'color', label: 'Colour', type: 'color' },
            { key: 'sortOrder', label: 'Sort order', type: 'number' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
      )}
      {tab === 'modifiers' && (
        <div className="grid grid-2">
          <div><h3 className="mb">Modifier groups</h3>
            <ResourcePage embedded title="Modifier groups" endpoint="modifier-groups" permission="inventory.manage" defaults={{ minSelect: 0, maxSelect: 1 }}
              columns={[col.text('name', 'Group'), col.num('minSelect', 'Min'), col.num('maxSelect', 'Max'), col.bool('isRequired', 'Required')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'minSelect', label: 'Min choices', type: 'number' }, { key: 'maxSelect', label: 'Max choices', type: 'number' }, { key: 'isRequired', label: 'Required', type: 'checkbox' }]} />
          </div>
          <div><h3 className="mb">Modifiers / add-ons</h3>
            <ResourcePage embedded title="Modifiers" endpoint="modifiers" permission="inventory.manage" defaults={{ price: 0, isActive: true }}
              columns={[col.text('name', 'Modifier'), col.lookup('groupId', 'Group', 'modifier-groups'), col.money('price', 'Price')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'groupId', label: 'Group', type: 'lookup', lookup: 'modifier-groups', required: true }, { key: 'price', label: 'Extra price', type: 'money' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
          </div>
        </div>
      )}
      {tab === 'units' && (
        <ResourcePage embedded title="Units" endpoint="units" permission="inventory.manage" defaults={{ conversionFactor: 1 }}
          columns={[col.text('name', 'Unit'), col.text('abbreviation', 'Abbr.'), col.bool('allowFraction', 'Fractions'), col.lookup('baseUnitId', 'Base unit', 'units'), col.num('conversionFactor', 'Factor')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'abbreviation', label: 'Abbreviation', required: true }, { key: 'allowFraction', label: 'Allow fractional quantities', type: 'checkbox' },
            { key: 'baseUnitId', label: 'Base unit', type: 'lookup', lookup: 'units' }, { key: 'conversionFactor', label: 'Conversion factor to base', type: 'number' }]} />
      )}
      {options && <ProductOptionsAdmin product={options} onClose={() => setOptions(null)} />}
    </Page>
  )
}

function ProductOptionsAdmin({ product, onClose }: { product: any; onClose: () => void }) {
  const [tab, setTab] = useState<'variants' | 'packs' | 'modifiers'>('variants')
  return (
    <Modal title={`${product.name} – options`} size="xwide" onClose={onClose}>
      <div className="muted mb">Base price {money(product.price)}</div>
      <Tabs tabs={[{ id: 'variants', label: 'Variants (size, flavour…)' }, { id: 'packs', label: 'Packs & cases' }, { id: 'modifiers', label: 'Modifier groups' }]} value={tab} onChange={setTab} />
      {tab === 'variants' && (
        <ResourcePage embedded title="Variants" endpoint="product-variants" permission="inventory.manage" filters={{ productId: product.id }} defaults={{ productId: product.id, price: product.price, cost: product.cost, isActive: true }}
          columns={[col.text('name', 'Variant'), col.text('sku', 'SKU'), col.text('barcode', 'Barcode'), col.money('price', 'Price'), col.money('cost', 'Cost')]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'sku', label: 'SKU' }, { key: 'barcode', label: 'Barcode' }, { key: 'price', label: 'Price', type: 'money', required: true }, { key: 'cost', label: 'Cost', type: 'money' }]} />
      )}
      {tab === 'packs' && (
        <ResourcePage embedded title="Packs" endpoint="product-packs" permission="inventory.manage" filters={{ productId: product.id }} defaults={{ productId: product.id }}
          columns={[col.text('name', 'Pack'), col.num('quantity', 'Units'), col.text('barcode', 'Barcode'), col.money('price', 'Price')]}
          fields={[{ key: 'name', label: 'Name', required: true, placeholder: 'Case of 24' }, { key: 'quantity', label: 'Units in pack', type: 'number', required: true }, { key: 'barcode', label: 'Pack barcode' }, { key: 'price', label: 'Pack price', type: 'money', required: true }]} />
      )}
      {tab === 'modifiers' && (
        <ResourcePage embedded title="Linked groups" endpoint="product-modifier-groups" permission="inventory.manage" filters={{ productId: product.id }} defaults={{ productId: product.id }}
          columns={[col.lookup('groupId', 'Modifier group', 'modifier-groups')]}
          fields={[{ key: 'groupId', label: 'Modifier group', type: 'lookup', lookup: 'modifier-groups', required: true }]} />
      )}
    </Modal>
  )
}
