import { useEffect, useState } from 'react'
import { ClipboardList, Plus, Printer, Sparkles } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { DataTable, Field, Modal, PageHead, StatusBadge } from '../../components/ui'
import { addDays, num, todayIso } from '../../lib/format'
import { printHtml } from '../../lib/hardware'

/** Daily production plans from sales history + preorders, prep & ingredient-picking lists, and recording output. */
export function ProductionPage() {
  const { toast, branchId } = useApp()
  const [planning, setPlanning] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  return (
    <Page>
      <PageHead title="Production" sub="Plan tomorrow's bake, print prep & picking lists, and record what was produced">
        <button className="btn btn-primary" onClick={() => setPlanning(true)}><Plus /> New production plan</button>
      </PageHead>
      <ResourcePage key={tick} embedded readOnly title="Plans" endpoint="production-plans" sort="-planDate" onRowClick={(r) => setOpen(r.id)} columns={[
        { key: 'planNo', header: 'Plan', render: (r: any) => <span className="mono">{r.planNo}</span> }, col.date('planDate', 'For date'),
        col.lookup('branchId', 'Branch', 'branches'), col.status('status', 'Status'), col.text('notes', 'Notes'),
      ]} />
      {planning && <PlanModal branchId={branchId} onClose={() => setPlanning(false)} onCreated={(id) => { setPlanning(false); setTick((t) => t + 1); setOpen(id); toast('Plan created', 'success') }} />}
      {open && <PlanDetail id={open} onClose={() => { setOpen(null); setTick((t) => t + 1) }} />}
    </Page>
  )
}

function PlanModal({ branchId, onClose, onCreated }: { branchId: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { toast } = useApp()
  const [date, setDate] = useState(addDays(todayIso(), 1))
  const [rows, setRows] = useState<any[] | null>(null)
  const [qty, setQty] = useState<Record<string, number>>({})
  const suggest = async () => {
    const r = await api.get<any[]>(`/bakery/production/suggest?date=${date}&branchId=${branchId ?? ''}`)
    setRows(r); setQty(Object.fromEntries(r.map((x) => [x.productId, x.suggested])))
  }
  const create = async () => {
    try {
      const plan = await api.post('/bakery/production', { planDate: date, branchId, items: Object.entries(qty).filter(([, q]) => q > 0).map(([productId, plannedQty]) => ({ productId, plannedQty })) })
      onCreated(plan.id)
    } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <Modal title="New production plan" size="wide" onClose={onClose} footer={<button className="btn btn-primary" disabled={!rows} onClick={create}>Create plan</button>}>
      <div className="row mb">
        <Field label="Production date"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={suggest}><Sparkles /> Suggest quantities</button>
      </div>
      {rows && (
        <DataTable rows={rows.map((r) => ({ ...r, id: r.productId }))} columns={[
          { key: 'name', header: 'Product' },
          { key: 'averageSales', header: 'Avg sales (same weekday)', num: true },
          { key: 'preorders', header: 'Preorders', num: true },
          { key: 'onHand', header: 'On hand', num: true, render: (r) => num(r.onHand) },
          { key: 'plan', header: 'Plan qty', num: true, render: (r) => <input className="input" style={{ width: 90 }} type="number" value={qty[r.productId] ?? 0} onChange={(e) => setQty({ ...qty, [r.productId]: Number(e.target.value) })} /> },
        ]} />
      )}
    </Modal>
  )
}

function PlanDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { toast } = useApp()
  const [data, setData] = useState<any | null>(null)
  const [produced, setProduced] = useState<Record<string, { qty: number; loss: number }>>({})
  const load = () => api.get(`/bakery/production/${id}/lists`).then(setData)
  useEffect(() => { load() }, [id]) // eslint-disable-line

  const record = async () => {
    try {
      await api.post(`/bakery/production/${id}/produce`, Object.entries(produced).filter(([, v]) => v.qty > 0 || v.loss > 0).map(([itemId, v]) => ({ itemId, producedQty: v.qty, lossQty: v.loss })))
      toast('Production recorded – finished stock added, ingredients deducted', 'success'); setProduced({}); load()
    } catch (e: any) { toast(e.message, 'error') }
  }
  const printPrep = () => printHtml(`<div class="c big">PREP LIST</div><div class="c">${data.plan.planNo} · ${data.plan.planDate}</div><hr/>` +
    data.prep.map((p: any) => `<div class="big">${p.plannedQty} × ${p.product}</div><div class="s">${p.recipe ?? 'no recipe'} · ${p.batches} batch(es)${p.prepMinutes ? ` · ${p.prepMinutes} min` : ''}</div>
      ${p.ingredients.map((i: any) => `<div>□ ${i.quantity} ${i.unit} ${i.ingredient}</div>`).join('')}${p.instructions ? `<div class="s">${p.instructions}</div>` : ''}`).join('<hr/>'), { width: '190mm' })
  const printPick = () => printHtml(`<div class="c big">INGREDIENT PICKING LIST</div><div class="c">${data.plan.planNo} · ${data.plan.planDate}</div><hr/><table>
    <tr class="b"><td>Ingredient</td><td class="r">Required</td><td class="r">In stock</td><td class="r">Short</td></tr>` +
    data.picking.map((i: any) => `<tr><td>□ ${i.ingredient}</td><td class="r">${num(i.required, 3)} ${i.unit}</td><td class="r">${num(i.inStock, 3)}</td><td class="r b">${i.shortfall > 0 ? num(i.shortfall, 3) : ''}</td></tr>`).join('') + '</table>', { width: '190mm' })

  return (
    <Modal title={data ? `${data.plan.planNo} · ${data.plan.planDate}` : 'Plan'} size="xwide" onClose={onClose} footer={data && <>
      <button className="btn" onClick={printPrep}><Printer /> Prep list</button>
      <button className="btn" onClick={printPick}><ClipboardList /> Picking list</button>
      <button className="btn btn-primary" onClick={record}>Record production</button>
    </>}>
      {!data ? <div className="loading" role="status"><div className="spinner" aria-hidden="true" />Loading…</div> : (
        <div className="grid grid-2">
          <div>
            <h3 className="mb">Prep list <StatusBadge status={data.plan.status} /></h3>
            <table className="table">
              <thead><tr><th>Product</th><th className="num">Planned</th><th className="num">Done</th><th className="num">Produce now</th><th className="num">Loss</th></tr></thead>
              <tbody>{data.prep.map((p: any) => (
                <tr key={p.id}>
                  <td><div className="bold">{p.product}</div><div className="muted small">{p.batches} batch · {p.ingredients.map((i: any) => `${i.quantity}${i.unit} ${i.ingredient}`).join(', ')}</div></td>
                  <td className="num">{p.plannedQty}</td><td className="num">{p.producedQty} <StatusBadge status={p.status} /></td>
                  <td className="num"><input className="input" style={{ width: 76 }} type="number" value={produced[p.id]?.qty ?? ''} onChange={(e) => setProduced({ ...produced, [p.id]: { qty: Number(e.target.value), loss: produced[p.id]?.loss ?? 0 } })} /></td>
                  <td className="num"><input className="input" style={{ width: 64 }} type="number" value={produced[p.id]?.loss ?? ''} onChange={(e) => setProduced({ ...produced, [p.id]: { qty: produced[p.id]?.qty ?? 0, loss: Number(e.target.value) } })} /></td>
                </tr>))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="mb">Ingredient picking list</h3>
            <DataTable rows={data.picking.map((x: any, i: number) => ({ ...x, id: String(i) }))} columns={[
              { key: 'ingredient', header: 'Ingredient' },
              { key: 'required', header: 'Required', num: true, render: (r) => `${num(r.required, 3)} ${r.unit}` },
              { key: 'inStock', header: 'In stock', num: true, render: (r) => num(r.inStock, 3) },
              { key: 'shortfall', header: 'Short', num: true, render: (r) => r.shortfall > 0 ? <span style={{ color: 'var(--danger)', fontWeight: 650 }}>{num(r.shortfall, 3)}</span> : '✓' },
            ]} />
          </div>
        </div>
      )}
    </Modal>
  )
}
