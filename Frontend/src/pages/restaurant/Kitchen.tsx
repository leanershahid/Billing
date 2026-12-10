import { useEffect, useState } from 'react'
import { AlertTriangle, Check, ChefHat, Printer, RotateCcw } from 'lucide-react'
import { api } from '../../api/client'
import type { OrderItem } from '../../api/types'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { useLookup } from '../../components/ResourcePage'
import { Badge, Empty, PageHead } from '../../components/ui'
import { label, minutesSince } from '../../lib/format'
import { printHtml } from '../../lib/hardware'

interface Ticket { orderId: string; orderNumber: string; orderType: string; channel: string; notes?: string; customerName?: string; table?: string; firedAt?: string; items: OrderItem[] }

/** Kitchen display: tickets by station with prep timers; tap an item to advance it, bump to finish the ticket. */
export function KitchenPage() {
  const { toast } = useApp()
  const stations = useLookup('kitchen-stations')
  const [station, setStation] = useState<string>(localStorage.getItem('kds.station') ?? '')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [, setTick] = useState(0)

  const load = () => api.get<Ticket[]>(`/kitchen/tickets?includeReady=true${station ? `&stationId=${station}` : ''}`).then(setTickets).catch((e) => toast(e.message, 'error'))

  useEffect(() => {
    load()
    const t = setInterval(load, 8000)
    const clock = setInterval(() => setTick((x) => x + 1), 30000)
    return () => { clearInterval(t); clearInterval(clock) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station])

  const advance = async (item: OrderItem) => {
    const next = item.kitchenStatus === 'held' ? 'fired' : item.kitchenStatus === 'fired' ? 'preparing' : item.kitchenStatus === 'preparing' ? 'ready' : 'fired'
    await api.post(`/kitchen/items/${item.id}/status`, { status: next })
    load()
  }
  const bump = async (t: Ticket) => { await api.post(`/kitchen/orders/${t.orderId}/bump${station ? `?stationId=${station}` : ''}`); load() }

  const printTicket = (t: Ticket) => {
    const st = stations.find((s) => s.id === station)?.name ?? 'Kitchen'
    printHtml(`<div class="c big">${st}</div><div class="c b">${t.orderNumber}${t.table ? ` · ${t.table}` : ''} · ${label(t.orderType)}</div><hr/>` +
      t.items.filter((i) => i.kitchenStatus !== 'ready').map((i) => `<div class="big">${i.quantity} × ${i.name}</div>
        ${i.modifiers ? `<div>${JSON.parse(i.modifiers).map((m: any) => m.name).join(', ')}</div>` : ''}${i.notes ? `<div>${i.notes}</div>` : ''}
        ${i.allergyNotes ? `<div class="b">ALLERGY: ${i.allergyNotes}</div>` : ''}`).join('<hr/>'), { width: '72mm' })
  }

  return (
    <Page>
      <PageHead title="Kitchen display" sub="Tap an item to move it fired → preparing → ready. Bump clears the ticket.">
        <select className="input" style={{ width: 200 }} value={station} onChange={(e) => { setStation(e.target.value); localStorage.setItem('kds.station', e.target.value) }}>
          <option value="">All stations</option>
          {stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </PageHead>
      {tickets.length === 0 ? <div className="card"><Empty title="Kitchen is clear" icon={ChefHat}>New orders appear here automatically every few seconds.</Empty></div> : (
        <div className="kds">
          {tickets.map((t) => {
            const mins = minutesSince(t.firedAt)
            const allReady = t.items.every((i) => i.kitchenStatus === 'ready' || i.kitchenStatus === 'held')
            return (
              <div className="ticket" key={t.orderId}>
                <div className={`ticket-head ${mins >= 20 ? 'late' : mins >= 12 ? 'warn' : ''}`}>
                  <div>
                    <div className="bold">{t.table ? `Table ${t.table}` : label(t.orderType)} · {t.orderNumber.slice(-7)}</div>
                    <div className="small">{t.customerName ?? label(t.channel)}</div>
                  </div>
                  <div className="timer" aria-label={`${mins} minutes since fired${mins >= 20 ? ', late' : mins >= 12 ? ', running long' : ''}`}>
                    <small>{mins >= 20 ? 'Late' : mins >= 12 ? 'Long' : 'On time'}</small>{mins}m
                  </div>
                </div>
                {t.notes && <div className="ticket-item" style={{ cursor: 'default', background: 'var(--warning-bg)' }}>📝 {t.notes}</div>}
                {t.items.map((i) => (
                  <button type="button" key={i.id} className={`ticket-item ${i.kitchenStatus === 'ready' ? 'ready' : ''}`} onClick={() => advance(i)}
                    aria-label={`${i.quantity} ${i.name}, ${label(i.kitchenStatus)}. Tap to advance.`}>
                    <span className="q">{i.quantity}×</span>
                    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span className="bold">{i.name} {i.course > 1 && <Badge tone="neutral">Course {i.course}</Badge>} {i.seat && <Badge tone="neutral">Seat {i.seat}</Badge>}</span>
                      {i.modifiers && <span className="mods">{JSON.parse(i.modifiers).map((m: any) => m.name).join(', ')}</span>}
                      {i.notes && <span className="mods">“{i.notes}”</span>}
                      {i.allergyNotes && <span className="allergy"><AlertTriangle size={14} aria-hidden="true" /> Allergy: {i.allergyNotes}</span>}
                    </span>
                    <Badge icon tone={i.kitchenStatus === 'held' ? 'neutral' : i.kitchenStatus === 'preparing' ? 'warning' : i.kitchenStatus === 'ready' ? 'success' : 'info'}>{label(i.kitchenStatus)}</Badge>
                  </button>
                ))}
                <div className="row" style={{ padding: 12 }}>
                  <button className="btn icon-btn" onClick={() => printTicket(t)} aria-label="Print ticket" title="Print ticket"><Printer /></button>
                  <div style={{ flex: 1 }} />
                  <button className={`btn btn-lg ${allReady ? 'btn-success' : 'btn-primary'}`} onClick={() => bump(t)}>
                    {allReady ? <><RotateCcw aria-hidden="true" /> Mark served</> : <><Check aria-hidden="true" /> Bump ready</>}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Page>
  )
}
