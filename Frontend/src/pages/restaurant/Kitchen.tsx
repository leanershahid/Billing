import { useEffect, useState } from 'react'
import { Check, Printer, RotateCcw } from 'lucide-react'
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
      {tickets.length === 0 ? <Empty>No open tickets. New orders appear here automatically.</Empty> : (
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
                  <div className="bold" style={{ fontSize: 18 }}>{mins}m</div>
                </div>
                {t.notes && <div className="ticket-item" style={{ cursor: 'default', background: 'var(--warning-bg)' }}>📝 {t.notes}</div>}
                {t.items.map((i) => (
                  <div key={i.id} className={`ticket-item ${i.kitchenStatus === 'ready' ? 'ready' : ''}`} onClick={() => advance(i)}>
                    <div className="q">{i.quantity}×</div>
                    <div style={{ flex: 1 }}>
                      <div className="bold">{i.name} {i.course > 1 && <Badge tone="neutral">C{i.course}</Badge>} {i.seat && <Badge tone="neutral">S{i.seat}</Badge>}</div>
                      {i.modifiers && <div className="mods">{JSON.parse(i.modifiers).map((m: any) => m.name).join(', ')}</div>}
                      {i.notes && <div className="mods">“{i.notes}”</div>}
                      {i.allergyNotes && <div className="allergy">⚠ {i.allergyNotes}</div>}
                    </div>
                    <Badge tone={i.kitchenStatus === 'held' ? 'neutral' : i.kitchenStatus === 'preparing' ? 'warning' : i.kitchenStatus === 'ready' ? 'success' : 'info'}>{label(i.kitchenStatus)}</Badge>
                  </div>
                ))}
                <div className="row" style={{ padding: 10 }}>
                  <button className="btn btn-sm" onClick={() => printTicket(t)}><Printer /></button>
                  <div style={{ flex: 1 }} />
                  <button className={`btn btn-sm ${allReady ? '' : 'btn-primary'}`} onClick={() => bump(t)}>
                    {allReady ? <><RotateCcw /> Served</> : <><Check /> Bump ready</>}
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
