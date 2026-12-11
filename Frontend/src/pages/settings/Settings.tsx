import { useEffect, useState } from 'react'
import { Printer, Scale, Save } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { EntityForm, ResourcePage, col, invalidateLookup, useLookup } from '../../components/ResourcePage'
import { Badge, DataTable, Field, PageHead, Tabs, useLoad } from '../../components/ui'
import { hardwareSupport, openCashDrawer, printHtml, readScaleWeight } from '../../lib/hardware'
import { label } from '../../lib/format'

type Tab = 'business' | 'branches' | 'users' | 'roles' | 'taxes' | 'stations' | 'devices' | 'integrations' | 'logs'

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('business')
  return (
    <Page>
      <PageHead title="Settings" sub="Business, locations, users & permissions, taxes, hardware and integrations" />
      <Tabs tabs={[{ id: 'business', label: 'Business & POS' }, { id: 'branches', label: 'Locations & registers' }, { id: 'users', label: 'Users' }, { id: 'roles', label: 'Roles & permissions' },
        { id: 'taxes', label: 'Taxes & charges' }, { id: 'stations', label: 'Kitchen stations' }, { id: 'devices', label: 'Hardware' }, { id: 'integrations', label: 'Integrations' }, { id: 'logs', label: 'Activity log' }]}
        value={tab} onChange={setTab} />
      {tab === 'business' && <BusinessSettings />}
      {tab === 'branches' && (
        <div className="grid grid-2">
          <div><h3 className="mb">Branches / outlets</h3>
            <ResourcePage embedded title="Branches" endpoint="branches" permission="settings.manage" defaults={{ businessType: 'mixed', currency: 'INR', isActive: true }}
              columns={[col.text('name', 'Name'), col.text('code', 'Code'), col.label('businessType', 'Type'), col.text('currency', 'Currency')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'code', label: 'Code', required: true },
                { key: 'businessType', label: 'Business type', type: 'select', options: ['bakery', 'restaurant', 'supermarket', 'mixed'], required: true },
                { key: 'currency', label: 'Currency', required: true }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'taxNumber', label: 'Tax number' },
                { key: 'timezone', label: 'Time zone' }, { key: 'address', label: 'Address', type: 'textarea' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
          </div>
          <div><h3 className="mb">Registers / checkout lanes</h3>
            <ResourcePage embedded title="Registers" endpoint="registers" permission="settings.manage" defaults={{ isActive: true }}
              columns={[col.text('name', 'Name'), col.text('code', 'Code'), col.lookup('branchId', 'Branch', 'branches'), col.bool('isActive', 'Active')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'code', label: 'Code', required: true }, { key: 'branchId', label: 'Branch', type: 'lookup', lookup: 'branches', required: true }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
          </div>
        </div>
      )}
      {tab === 'users' && <Users />}
      {tab === 'roles' && <Roles />}
      {tab === 'taxes' && (
        <div className="grid grid-2">
          <div><h3 className="mb">Tax rates</h3>
            <ResourcePage embedded title="Tax rates" endpoint="tax-rates" permission="settings.manage" defaults={{ rate: 0, isActive: true }}
              columns={[col.text('name', 'Name'), col.percent('rate', 'Rate'), col.bool('isInclusive', 'Inclusive'), col.bool('isDefault', 'Default')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'rate', label: 'Rate (0.05 = 5%)', type: 'number', required: true },
                { key: 'isInclusive', label: 'Prices include this tax', type: 'checkbox' }, { key: 'isDefault', label: 'Default rate', type: 'checkbox' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
          </div>
          <div><h3 className="mb">Service charges</h3>
            <ResourcePage embedded title="Service charges" endpoint="service-charges" permission="settings.manage" defaults={{ rate: 0.1, orderTypes: ['dine_in'], isActive: true }}
              columns={[col.text('name', 'Name'), col.percent('rate', 'Rate'), { key: 'orderTypes', header: 'Order types', render: (s: any) => s.orderTypes.length ? s.orderTypes.map(label).join(', ') : 'All' }, col.bool('isActive', 'Active')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'rate', label: 'Rate (0.10 = 10%)', type: 'number', required: true },
                { key: 'orderTypes', label: 'Order types (blank = all)', type: 'tags', placeholder: 'dine_in, delivery' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
          </div>
        </div>
      )}
      {tab === 'stations' && (
        <ResourcePage embedded title="Kitchen stations" endpoint="kitchen-stations" permission="settings.manage" defaults={{ isActive: true }}
          columns={[col.text('name', 'Station'), col.lookup('branchId', 'Branch', 'branches'), col.text('printerName', 'Printer'),
            { key: 'color', header: 'Colour', render: (c: any) => <span style={{ display: 'inline-block', width: 22, height: 14, borderRadius: 4, background: c.color }} /> }]}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'branchId', label: 'Branch', type: 'lookup', lookup: 'branches' }, { key: 'printerName', label: 'Ticket printer name' },
            { key: 'color', label: 'Colour', type: 'color' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
      )}
      {tab === 'devices' && <Devices />}
      {tab === 'integrations' && (
        <>
          <div className="banner info mb">Delivery platforms and e-commerce stores post orders to <span className="mono">POST /api/integrations/webhook/&lt;provider&gt;</span> with the <span className="mono">X-Webhook-Secret</span> header. Accounting: use Reports → Accounting journal (CSV) for QuickBooks / Xero import.</div>
          <ResourcePage embedded title="Integrations" endpoint="integrations" permission="settings.manage"
            columns={[col.text('provider', 'Provider'), col.label('integrationType', 'Type'), { key: 'isEnabled', header: 'Status', render: (i: any) => i.isEnabled ? <Badge tone="success">Enabled</Badge> : <Badge tone="neutral">Off</Badge> }, col.dateTime('lastSyncAt', 'Last sync')]}
            fields={[{ key: 'provider', label: 'Provider', required: true }, { key: 'integrationType', label: 'Type', type: 'select', options: ['payment', 'accounting', 'ecommerce', 'delivery', 'messaging'], required: true },
              { key: 'isEnabled', label: 'Enabled', type: 'checkbox' }, { key: 'config', label: 'Configuration (JSON – API keys are stored server-side)', type: 'json' }]} />
        </>
      )}
      {tab === 'logs' && (
        <div className="grid" style={{ gap: 20 }}>
          <ResourcePage embedded readOnly title="Activity" endpoint="activity-logs" columns={[col.dateTime('createdAt', 'When'), col.text('userName', 'User'), col.text('action', 'Action'), col.text('entity', 'Entity'),
            { key: 'details', header: 'Details', render: (l: any) => <span className="mono small">{l.details}</span> }]} />
          <div><h3 className="mb">Manager approvals</h3>
            <ResourcePage embedded readOnly title="Approvals" endpoint="manager-approvals" columns={[col.dateTime('createdAt', 'When'), col.label('action', 'Action'),
              col.lookup('requestedBy', 'Requested by', 'users'), col.lookup('approvedBy', 'Approved by', 'users'), col.text('reason', 'Reason'), col.text('reference', 'Reference'), col.bool('used', 'Used')]} />
          </div>
        </div>
      )}
    </Page>
  )
}

const SECTIONS: { key: string; title: string; fields: { key: string; label: string; type?: 'text' | 'number' | 'checkbox' | 'textarea' }[] }[] = [
  { key: 'business', title: 'Business', fields: [{ key: 'name', label: 'Business name' }, { key: 'address', label: 'Address' }, { key: 'phone', label: 'Phone' }, { key: 'taxNumber', label: 'Tax number' }, { key: 'currency', label: 'Currency code (INR = Indian Rupee ₹)' }] },
  { key: 'receipt', title: 'Receipts', fields: [{ key: 'header', label: 'Header message', type: 'textarea' }, { key: 'footer', label: 'Footer message', type: 'textarea' }, { key: 'paperWidth', label: 'Paper width (mm)', type: 'number' }] },
  { key: 'pos', title: 'Point of sale', fields: [{ key: 'defaultOrderType', label: 'Default order type' }, { key: 'requireOpenShift', label: 'Require an open cashier shift to take payment', type: 'checkbox' },
    { key: 'allowNegativeStock', label: 'Allow selling below zero stock', type: 'checkbox' }, { key: 'endOfDayDiscountPercent', label: 'Default end-of-day discount %', type: 'number' }] },
  { key: 'approvals', title: 'Manager approvals', fields: [{ key: 'maxDiscountPercentWithoutApproval', label: 'Max discount % without approval', type: 'number' },
    { key: 'refundRequiresApproval', label: 'Refunds require approval', type: 'checkbox' }, { key: 'voidRequiresApproval', label: 'Voids require approval', type: 'checkbox' }, { key: 'priceOverrideRequiresApproval', label: 'Price overrides require approval', type: 'checkbox' }] },
  { key: 'loyalty', title: 'Loyalty', fields: [{ key: 'enabled', label: 'Loyalty enabled', type: 'checkbox' }, { key: 'pointsPerCurrency', label: 'Points per 1.00 spent', type: 'number' }, { key: 'pointValue', label: 'Value of 1 point when redeemed', type: 'number' }, { key: 'minRedeem', label: 'Minimum points to redeem', type: 'number' }] },
  { key: 'scaleBarcode', title: 'Variable-weight barcodes', fields: [{ key: 'mode', label: 'Embedded value: price or weight' }, { key: 'itemDigits', label: 'Item code digits', type: 'number' }, { key: 'valueDigits', label: 'Value digits', type: 'number' }, { key: 'valueDivisor', label: 'Value divisor (100 = cents, 1000 = grams)', type: 'number' }] },
]

function BusinessSettings() {
  const { settings, reloadSettings, toast } = useApp()
  const [values, setValues] = useState<Record<string, any>>(settings)
  useEffect(() => setValues(settings), [settings])
  const save = async (key: string) => {
    try { await api.put(`/settings/${key}`, values[key] ?? {}); await reloadSettings(); toast('Settings saved', 'success') } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <div className="grid grid-2">
      {SECTIONS.map((s) => (
        <div className="card" key={s.key}>
          <div className="card-head"><h3>{s.title}</h3><div className="spacer" /><button className="btn btn-sm btn-primary" onClick={() => save(s.key)}><Save /> Save</button></div>
          <div className="card-pad form-grid">
            {s.fields.map((f) => {
              const v = values[s.key]?.[f.key]
              const set = (nv: any) => setValues({ ...values, [s.key]: { ...(values[s.key] ?? {}), [f.key]: nv } })
              if (f.type === 'checkbox') return <label key={f.key} className="checkbox full"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> {f.label}</label>
              if (f.type === 'textarea') return <Field key={f.key} label={f.label} full><textarea className="input" value={v ?? ''} onChange={(e) => set(e.target.value)} /></Field>
              return <Field key={f.key} label={f.label}><input className="input" type={f.type === 'number' ? 'number' : 'text'} step="any" value={v ?? ''} onChange={(e) => set(f.type === 'number' ? Number(e.target.value) : e.target.value)} /></Field>
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function Users() {
  const { toast } = useApp()
  const { data, reload } = useLoad(() => api.get('/users'), [])
  const roles = useLookup('roles')
  const [editing, setEditing] = useState<any | null>(null)
  return (
    <>
      <div className="row mb"><div style={{ flex: 1 }} /><button className="btn btn-primary" onClick={() => setEditing({ isActive: true })}>New user</button></div>
      <div className="card">
        <DataTable rows={data?.items ?? []} onRowClick={setEditing} columns={[
          { key: 'fullName', header: 'Name' }, { key: 'email', header: 'Email' },
          { key: 'roleId', header: 'Role', render: (u: any) => roles.find((r) => r.id === u.roleId)?.name },
          { key: 'isActive', header: 'Status', render: (u: any) => u.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge> },
          { key: 'lastLoginAt', header: 'Last login', render: (u: any) => u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : '' },
        ]} />
      </div>
      {editing && (
        <EntityForm title={editing.id ? 'Edit user' : 'New user'} initial={editing} onClose={() => setEditing(null)}
          fields={[{ key: 'fullName', label: 'Full name', required: true }, { key: 'email', label: 'Email', required: true },
            { key: 'password', label: editing.id ? 'New password (leave blank to keep)' : 'Password', type: 'password', required: !editing.id },
            { key: 'pin', label: 'PIN (quick login & manager approval)', type: 'password' },
            { key: 'roleId', label: 'Role', type: 'lookup', lookup: 'roles', required: true }, { key: 'branchId', label: 'Home branch', type: 'lookup', lookup: 'branches' },
            { key: 'isActive', label: 'Active', type: 'checkbox' }]}
          onSubmit={async (v) => {
            if (v.id) await api.put(`/users/${v.id}`, v); else await api.post('/users', v)
            invalidateLookup('users'); toast('User saved', 'success'); reload()
          }} />
      )}
    </>
  )
}

function Roles() {
  const { toast } = useApp()
  const { data, reload } = useLoad(() => Promise.all([api.get('/roles?pageSize=100'), api.get<string[]>('/auth/permissions')]), [])
  const [editing, setEditing] = useState<any | null>(null)
  if (!data) return null
  const [roles, perms] = data
  const save = async () => {
    try {
      if (editing.id) await api.put(`/roles/${editing.id}`, editing); else await api.post('/roles', editing)
      toast('Role saved – users get new permissions at next sign-in', 'success'); setEditing(null); reload()
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <div className="grid grid-2">
      <div className="card">
        <div className="card-head"><h3>Roles</h3><div className="spacer" /><button className="btn btn-sm btn-primary" onClick={() => setEditing({ name: '', permissions: [] })}>New role</button></div>
        <DataTable rows={roles.items} onRowClick={(r) => setEditing({ ...r })} columns={[{ key: 'name', header: 'Role' }, { key: 'description', header: 'Description' },
          { key: 'permissions', header: 'Permissions', render: (r: any) => r.permissions.includes('*') ? <Badge tone="success">All</Badge> : `${r.permissions.length}` }]} />
      </div>
      {editing && (
        <div className="card">
          <div className="card-head"><h3>{editing.id ? editing.name : 'New role'}</h3><div className="spacer" /><button className="btn btn-sm btn-primary" onClick={save}><Save /> Save</button></div>
          <div className="card-pad stack">
            <div className="form-grid">
              <Field label="Name"><input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label="Description"><input className="input" value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
            </div>
            <label className="checkbox"><input type="checkbox" checked={editing.permissions.includes('*')} onChange={(e) => setEditing({ ...editing, permissions: e.target.checked ? ['*'] : [] })} /> <b>Full access (administrator)</b></label>
            <div className="grid grid-2" style={{ gap: 6 }}>
              {perms.map((p) => (
                <label key={p} className="checkbox">
                  <input type="checkbox" disabled={editing.permissions.includes('*')} checked={editing.permissions.includes(p) || editing.permissions.includes('*')}
                    onChange={(e) => setEditing({ ...editing, permissions: e.target.checked ? [...editing.permissions, p] : editing.permissions.filter((x: string) => x !== p) })} />
                  <span className="mono small">{p}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Devices() {
  const { toast } = useApp()
  const [weight, setWeight] = useState<string>('')
  return (
    <div className="stack">
      <div className="grid grid-4">
        <div className="card card-pad stack"><h3>Receipt printer</h3><p className="muted small">Printed via the system printer (80 mm). Set it as default and enable kiosk printing for silent printing.</p>
          <button className="btn" onClick={() => printHtml('<div class="c big">Test receipt</div><hr/><div>Printer is working ✓</div>')}><Printer /> Test print</button></div>
        <div className="card card-pad stack"><h3>Cash drawer</h3><p className="muted small">Opened by an ESC/POS pulse through the receipt printer (Web Serial, Chrome/Edge).</p>
          <button className="btn" disabled={!hardwareSupport.serial} onClick={async () => toast(await openCashDrawer() ? 'Drawer kicked' : 'Could not open drawer', 'success')}>Test drawer</button></div>
        <div className="card card-pad stack"><h3>Scale</h3><p className="muted small">Serial scales (e.g. CAS, Mettler) via Web Serial. Weighed items prompt for weight at the POS.</p>
          <button className="btn" disabled={!hardwareSupport.serial} onClick={async () => { const w = await readScaleWeight(); setWeight(w == null ? 'no reading' : `${w} kg`) }}><Scale /> Read weight</button>
          {weight && <div className="bold">{weight}</div>}</div>
        <div className="card card-pad stack"><h3>Scanners</h3><p className="muted small">USB / Bluetooth scanners in keyboard mode work anywhere in the POS – no setup needed. Variable-weight & PLU codes are decoded automatically.</p></div>
      </div>
      <ResourcePage embedded title="Devices" endpoint="devices" permission="settings.manage" defaults={{ isActive: true, connection: 'browser' }}
        columns={[col.text('name', 'Device'), col.label('deviceType', 'Type'), col.label('connection', 'Connection'), col.lookup('branchId', 'Branch', 'branches'), col.lookup('registerId', 'Register', 'registers'), col.bool('isActive', 'Active')]}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'deviceType', label: 'Type', type: 'select', required: true, options: ['receipt_printer', 'label_printer', 'scanner', 'scale', 'cash_drawer', 'kitchen_display', 'payment_terminal'] },
          { key: 'connection', label: 'Connection', type: 'select', options: ['browser', 'serial', 'usb', 'network'] }, { key: 'branchId', label: 'Branch', type: 'lookup', lookup: 'branches' },
          { key: 'registerId', label: 'Register', type: 'lookup', lookup: 'registers' }, { key: 'config', label: 'Config (JSON)', type: 'json' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]} />
    </div>
  )
}
