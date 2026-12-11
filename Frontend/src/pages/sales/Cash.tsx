import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, HandCoins, Lock, Printer } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { Field, Modal, PageHead, Spinner, Stat, useLoad } from '../../components/ui'
import { dateTime, label, money } from '../../lib/format'
import { printHtml } from '../../lib/hardware'
import { OpenShiftModal } from '../pos/PosPage'

// Indian notes and coins
const DENOMS = [500, 200, 100, 50, 20, 10, 5, 2, 1]

export function CashPage() {
  const { toast, user } = useApp()
  const { data: shift, loading, reload } = useLoad(() => api.get('/cash/current'), [])
  const { data: report, reload: reloadReport } = useLoad(() => (shift ? api.get(`/cash/${shift.id}/report`) : Promise.resolve(null)), [shift?.id])
  const [modal, setModal] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [counts, setCounts] = useState<Record<number, number>>({})
  const [notes, setNotes] = useState('')
  const counted = DENOMS.reduce((s, d) => s + d * (counts[d] ?? 0), 0)

  const movement = async () => {
    try {
      await api.post(`/cash/${shift.id}/movements`, { movementType: modal, amount: Number(amount), reason })
      toast(`${label(modal!)} recorded`, 'success'); setModal(null); setAmount(''); setReason(''); reloadReport()
    } catch (e: any) { toast(e.message, 'error') }
  }

  const close = async () => {
    try {
      const r = await api.post(`/cash/${shift.id}/close`, { countedCash: counted, notes })
      printReport(r, 'Z REPORT')
      toast(`Shift closed. Variance ${money(r.shift.variance)}`, Math.abs(r.shift.variance) > 0.01 ? 'error' : 'success')
      setModal(null); reload()
    } catch (e: any) { toast(e.message, 'error') }
  }

  const printReport = (r: any, title: string) => printHtml(`<div class="c big">${title}</div><div class="c s">${user?.fullName} · ${dateTime(r.shift.openedAt)}${r.shift.closedAt ? ` – ${dateTime(r.shift.closedAt)}` : ''}</div><hr/>
    <table><tr><td>Opening float</td><td class="r">${money(r.shift.openingBalance)}</td></tr>
    <tr><td>Orders</td><td class="r">${r.orderCount}</td></tr><tr><td>Gross sales</td><td class="r">${money(r.grossSales)}</td></tr>
    <tr><td>Discounts</td><td class="r">${money(r.discounts)}</td></tr><tr><td>Tax</td><td class="r">${money(r.taxes)}</td></tr>
    <tr><td>Tips</td><td class="r">${money(r.tips)}</td></tr><tr><td>Refunds (cash)</td><td class="r">${money(r.refunds)}</td></tr><tr><td>Voids</td><td class="r">${r.voids}</td></tr></table><hr/>
    <table>${r.paymentsByMethod.map((p: any) => `<tr><td>${label(p.method)} (${p.count})</td><td class="r">${money(p.amount)}</td></tr>`).join('')}</table><hr/>
    <table>${r.movements.map((m: any) => `<tr><td>${label(m.movementType)} ${m.reason ?? ''}</td><td class="r">${money(m.amount)}</td></tr>`).join('')}</table><hr/>
    <table><tr class="b"><td>Expected cash</td><td class="r">${money(r.expectedCash)}</td></tr>
    ${r.shift.countedCash != null ? `<tr><td>Counted</td><td class="r">${money(r.shift.countedCash)}</td></tr><tr class="b"><td>Variance</td><td class="r">${money(r.shift.variance)}</td></tr>` : ''}</table>`)

  return (
    <Page>
      <PageHead title="Cash & shifts" sub="Opening float, cash drops, payouts, X/Z reports and end-of-day reconciliation">
        {!shift && !loading && <button className="btn btn-primary" onClick={() => setModal('open')}>Open shift</button>}
      </PageHead>
      {loading ? <Spinner /> : shift && report && (
        <div className="stack mb">
          <div className="grid grid-4">
            <Stat label="Shift opened" value={new Date(shift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} sub={`Float ${money(shift.openingBalance)}`} />
            <Stat label="Orders" value={report.orderCount} sub={`${money(report.grossSales)} gross`} />
            <Stat label="Expected cash in drawer" value={money(report.expectedCash)} />
            <Stat label="Card · other" value={`${money(shift.cardSales)} · ${money(shift.otherSales)}`} />
          </div>
          <div className="row">
            <button className="btn" onClick={() => setModal('drop')}><ArrowUpFromLine /> Cash drop</button>
            <button className="btn" onClick={() => setModal('payout')}><HandCoins /> Payout</button>
            <button className="btn" onClick={() => setModal('pay_in')}><ArrowDownToLine /> Pay in</button>
            <button className="btn" onClick={() => printReport(report, 'X REPORT')}><Printer /> X report</button>
            <div style={{ flex: 1 }} />
            <button className="btn btn-primary" onClick={() => setModal('close')}><Lock /> Close shift (Z)</button>
          </div>
        </div>
      )}
      <h3 className="mb">Shift history</h3>
      <ResourcePage embedded readOnly title="Shifts" endpoint="shifts" sort="-openedAt" columns={[
        col.dateTime('openedAt', 'Opened'), col.dateTime('closedAt', 'Closed'), col.lookup('userId', 'Cashier', 'users'), col.lookup('registerId', 'Register', 'registers'),
        col.money('openingBalance', 'Float'), col.money('cashSales', 'Cash'), col.money('cardSales', 'Card'), col.money('expectedCash', 'Expected'), col.money('countedCash', 'Counted'),
        { key: 'variance', header: 'Variance', num: true, render: (s: any) => s.variance == null ? '' : <span style={{ color: Math.abs(s.variance) > 0.01 ? 'var(--danger)' : 'var(--success)', fontWeight: 600 }}>{money(s.variance)}</span> },
        col.status('status', 'Status'),
      ]} onRowClick={async (s) => printReport(await api.get(`/cash/${s.id}/report`), s.status === 'closed' ? 'Z REPORT (copy)' : 'X REPORT')} />

      {modal === 'open' && <OpenShiftModal onClose={() => setModal(null)} onOpened={() => { setModal(null); reload() }} />}
      {(modal === 'drop' || modal === 'payout' || modal === 'pay_in') && (
        <Modal title={label(modal)} onClose={() => setModal(null)} footer={<button className="btn btn-primary" disabled={!Number(amount)} onClick={movement}>Record</button>}>
          <div className="form-grid">
            <Field label="Amount"><input className="input input-lg" type="number" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Reason"><input className="input input-lg" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={modal === 'drop' ? 'To safe' : modal === 'payout' ? 'Supplier / petty cash' : 'Float top-up'} /></Field>
          </div>
        </Modal>
      )}
      {modal === 'close' && report && (
        <Modal title="Close shift – count the drawer" size="wide" onClose={() => setModal(null)} footer={<>
          <span style={{ marginRight: 'auto' }}>Expected <b>{money(report.expectedCash)}</b> · Counted <b>{money(counted)}</b> · Variance{' '}
            <b style={{ color: Math.abs(counted - report.expectedCash) > 0.01 ? 'var(--danger)' : 'var(--success)' }}>{money(counted - report.expectedCash)}</b></span>
          <button className="btn btn-primary" onClick={close}>Close shift & print Z report</button>
        </>}>
          <div className="grid grid-4" style={{ gap: 10 }}>
            {DENOMS.map((d) => (
              <Field key={d} label={money(d)}>
                <input className="input" type="number" min={0} value={counts[d] ?? ''} onChange={(e) => setCounts({ ...counts, [d]: Number(e.target.value) })} />
              </Field>
            ))}
          </div>
          <Field label="Notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </Modal>
      )}
    </Page>
  )
}
