import type { OrderDetail } from '../api/types'
import { dateTime, label, money } from './format'

export interface ReceiptSettings {
  business?: { name?: string; address?: string; phone?: string; taxNumber?: string }
  receipt?: { header?: string; footer?: string }
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

/** 80mm receipt / invoice HTML. Also used as the digital receipt (email/SMS link or download). */
export function receiptHtml(d: OrderDetail, s: ReceiptSettings, opts: { copy?: string; cashier?: string; table?: string } = {}) {
  const o = d.order
  const items = d.items.filter((i) => !i.isVoid)
  const lines = items.map((i) => {
    const mods = i.modifiers ? (JSON.parse(i.modifiers) as { name: string }[]).map((m) => m.name).join(', ') : ''
    return `<tr><td colspan="2">${esc(i.name)}${mods ? `<div class="s">${esc(mods)}</div>` : ''}${i.notes ? `<div class="s">${esc(i.notes)}</div>` : ''}</td></tr>
      <tr><td class="s">${i.quantity} × ${money(i.unitPrice)}</td><td class="r">${money(i.lineTotal)}</td></tr>
      ${i.discount > 0 ? `<tr><td class="s">  discount</td><td class="r">-${money(i.discount)}</td></tr>` : ''}
      ${i.returnedQty > 0 ? `<tr><td class="s">  returned ${i.returnedQty}</td><td></td></tr>` : ''}`
  }).join('')
  const pays = d.payments.map((p) =>
    `<tr><td>${esc(label(p.method))}${p.reference ? ` <span class="s">${esc(p.reference)}</span>` : ''}</td><td class="r">${money(p.amount + (p.changeGiven ?? 0))}</td></tr>`).join('')
  const taxByRate = new Map<number, number>()
  items.forEach((i) => taxByRate.set(i.taxRate, (taxByRate.get(i.taxRate) ?? 0) + i.taxAmount))
  return `
  <div class="c">
    <div class="big">${esc(s.business?.name ?? 'Receipt')}</div>
    <div class="s">${esc(s.business?.address ?? '')}</div>
    <div class="s">${esc(s.business?.phone ?? '')}${s.business?.taxNumber ? ` · Tax # ${esc(s.business.taxNumber)}` : ''}</div>
    ${s.receipt?.header ? `<div class="s" style="margin-top:4px">${esc(s.receipt.header)}</div>` : ''}
    ${opts.copy ? `<div class="b" style="margin-top:4px">${esc(opts.copy)}</div>` : ''}
  </div>
  <hr/>
  <table>
    <tr><td>${o.status === 'completed' ? 'Tax invoice' : 'Bill'}</td><td class="r b">${esc(o.orderNumber)}</td></tr>
    <tr><td class="s">${dateTime(o.completedAt ?? o.createdAt)}</td><td class="r s">${esc(label(o.orderType))}${opts.table ? ` · ${esc(opts.table)}` : ''}</td></tr>
    ${opts.cashier ? `<tr><td class="s">Served by</td><td class="r s">${esc(opts.cashier)}</td></tr>` : ''}
    ${o.customerName ? `<tr><td class="s">Customer</td><td class="r s">${esc(o.customerName)}</td></tr>` : ''}
  </table>
  <hr/>
  <table>${lines}</table>
  <hr/>
  <table>
    <tr><td>Subtotal</td><td class="r">${money(o.subtotal)}</td></tr>
    ${o.discountTotal > 0 ? `<tr><td>Discounts</td><td class="r">-${money(o.discountTotal)}</td></tr>` : ''}
    ${[...taxByRate.entries()].filter(([, v]) => v > 0).map(([r, v]) => `<tr><td>Tax ${(r * 100).toFixed(1)}%</td><td class="r">${money(v)}</td></tr>`).join('')}
    ${o.serviceCharge > 0 ? `<tr><td>Service charge</td><td class="r">${money(o.serviceCharge)}</td></tr>` : ''}
    ${o.tip > 0 ? `<tr><td>Tip</td><td class="r">${money(o.tip)}</td></tr>` : ''}
    <tr class="big"><td>TOTAL</td><td class="r">${money(o.total)}</td></tr>
  </table>
  <hr/>
  <table>${pays}
    ${o.changeDue > 0 ? `<tr class="b"><td>Change</td><td class="r">${money(o.changeDue)}</td></tr>` : ''}
    ${o.balanceDue > 0 ? `<tr class="b"><td>Balance due</td><td class="r">${money(o.balanceDue)}</td></tr>` : ''}
  </table>
  ${o.loyaltyEarned > 0 ? `<div class="c s" style="margin-top:6px">Points earned: ${o.loyaltyEarned}</div>` : ''}
  <hr/>
  <div class="c s">${esc(s.receipt?.footer ?? 'Thank you!')}</div>
  <div class="c s" style="margin-top:6px">*${esc(o.orderNumber)}*</div>`
}

export function kitchenTicketHtml(d: OrderDetail, station: string, table?: string) {
  const items = d.items.filter((i) => !i.isVoid && (i.kitchenStatus === 'fired'))
  return `<div class="c big">${esc(station)}</div>
    <div class="c b">${esc(d.order.orderNumber)} ${table ? `· ${esc(table)}` : ''} · ${esc(label(d.order.orderType))}</div><hr/>
    ${items.map((i) => `<div class="big">${i.quantity} × ${esc(i.name)}</div>
      ${i.modifiers ? `<div>${(JSON.parse(i.modifiers) as { name: string }[]).map((m) => esc(m.name)).join(', ')}</div>` : ''}
      ${i.notes ? `<div>Note: ${esc(i.notes)}</div>` : ''}${i.allergyNotes ? `<div class="b">ALLERGY: ${esc(i.allergyNotes)}</div>` : ''}`).join('<hr/>')}`
}
