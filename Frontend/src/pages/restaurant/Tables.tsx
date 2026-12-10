import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarPlus, Sparkles, Users } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col } from '../../components/ResourcePage'
import { Field, Modal, PageHead, Spinner, StatusBadge, Tabs, useLoad } from '../../components/ui'
import { money, time } from '../../lib/format'

export function TablesPage() {
  const { toast, branchId } = useApp()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'floor' | 'reservations' | 'setup'>('floor')
  const [floorIdx, setFloorIdx] = useState(0)
  const [seatTable, setSeatTable] = useState<any | null>(null)
  const { data, loading, reload } = useLoad(() => api.get<any[]>(`/restaurant/floors?branchId=${branchId ?? ''}`), [branchId])

  useEffect(() => {
    if (tab !== 'floor') return
    const t = setInterval(reload, 15000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  const openTable = (t: any) => {
    if (t.order) navigate(`/pos?order=${t.order.id}`)
    else if (t.table.status === 'cleaning') {
      api.post(`/restaurant/tables/${t.table.id}/status`, { status: 'available' }).then(() => { toast(`${t.table.name} is ready`, 'success'); reload() })
    } else setSeatTable(t.table)
  }

  const floors = data ?? []
  const floor = floors[floorIdx]
  const counts: Record<string, number> = floors.flatMap((f: any) => f.tables as any[]).reduce((a: Record<string, number>, t: any) => ({ ...a, [t.table.status]: (a[t.table.status] ?? 0) + 1 }), {} as Record<string, number>)

  return (
    <Page>
      <PageHead title="Tables & floor" sub={`${counts.available ?? 0} available · ${counts.occupied ?? 0} occupied · ${counts.reserved ?? 0} reserved · ${counts.cleaning ?? 0} cleaning`}>
        <button className="btn" onClick={() => navigate('/pos?type=takeaway')}>Takeaway order</button>
        <button className="btn btn-primary" onClick={() => navigate('/pos?type=counter')}>Counter order</button>
      </PageHead>
      <Tabs tabs={[{ id: 'floor', label: 'Floor plan' }, { id: 'reservations', label: 'Reservations' }, { id: 'setup', label: 'Floors & tables setup' }]} value={tab} onChange={setTab} />
      {tab === 'floor' && (loading && !data ? <Spinner label="Loading floor plan…" /> : (
        <>
          <div className="row between mb">
            <div className="chips" role="group" aria-label="Floor">
              {floors.map((f, i) => <button key={f.floor.id} className={`chip ${i === floorIdx ? 'active' : ''}`} aria-pressed={i === floorIdx} onClick={() => setFloorIdx(i)}>{f.floor.name}</button>)}
            </div>
            <div className="legend" aria-hidden="true">
              <span><i /> Available</span><span><i className="occupied" /> Occupied</span><span><i className="reserved" /> Reserved</span><span><i className="cleaning" /> Cleaning</span>
            </div>
          </div>
          {floor && (
            <div className="floor">
              {floor.tables.map((t: any) => (
                <button type="button" key={t.table.id} className={`table-shape ${t.table.shape} ${t.table.status}`} style={{ left: t.table.posX, top: t.table.posY }} onClick={() => openTable(t)}
                  aria-label={`Table ${t.table.name}, ${t.table.status}, ${t.table.seats} seats${t.order ? `, open check ${money(t.order.total)}, seated ${t.order.minutes} minutes` : ''}`}>
                  <span className="t-name">{t.table.name}</span>
                  <span className="state">{t.table.status}</span>
                  <span className="sub"><Users size={12} aria-hidden="true" /> {t.order ? `${t.order.guests}/${t.table.seats}` : t.table.seats}</span>
                  {t.order && <span className="sub">{money(t.order.total)} · {t.order.minutes}m</span>}
                  {!t.order && t.nextReservation && <span className="sub">Res {time(t.nextReservation.reservedAt)}</span>}
                  {t.table.status === 'cleaning' && <span className="sub"><Sparkles size={12} aria-hidden="true" /> Tap when clean</span>}
                </button>
              ))}
            </div>
          )}
        </>
      ))}
      {tab === 'reservations' && (
        <ResourcePage embedded title="Reservations" endpoint="reservations" sort="reservedAt" permission="pos.sell"
          defaults={{ partySize: 2, durationMinutes: 90, status: 'booked', branchId }}
          columns={[col.dateTime('reservedAt', 'When'), col.text('customerName', 'Name'), col.text('phone', 'Phone'), col.num('partySize', 'Party'),
            col.lookup('tableId', 'Table', 'dining-tables'), col.status('status', 'Status'), col.text('notes', 'Notes')]}
          rowActions={(r, reload) => r.status === 'booked' ? (
            <button className="btn btn-sm" onClick={() => api.post(`/restaurant/reservations/${r.id}/seat`).then(() => {
              reload(); if (r.tableId) navigate(`/pos?table=${r.tableId}&guests=${r.partySize}`)
            })}><CalendarPlus /> Seat</button>) : null}
          fields={[
            { key: 'customerName', label: 'Name', required: true }, { key: 'phone', label: 'Phone' },
            { key: 'reservedAt', label: 'Date & time', type: 'datetime', required: true }, { key: 'partySize', label: 'Party size', type: 'number' },
            { key: 'tableId', label: 'Table', type: 'lookup', lookup: 'dining-tables' }, { key: 'durationMinutes', label: 'Duration (min)', type: 'number' },
            { key: 'status', label: 'Status', type: 'select', options: ['booked', 'seated', 'completed', 'cancelled', 'no_show'], required: true },
            { key: 'notes', label: 'Notes', type: 'textarea' },
          ]} />
      )}
      {tab === 'setup' && (
        <div className="grid grid-2">
          <div><h3 className="mb">Floors</h3>
            <ResourcePage embedded title="Floors" endpoint="floors" permission="restaurant.manage" defaults={{ branchId, sortOrder: 0 }}
              columns={[col.text('name', 'Name'), col.num('sortOrder', 'Order')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'branchId', label: 'Branch', type: 'lookup', lookup: 'branches', required: true }, { key: 'sortOrder', label: 'Sort order', type: 'number' }]} />
          </div>
          <div><h3 className="mb">Tables</h3>
            <ResourcePage embedded title="Tables" endpoint="dining-tables" permission="restaurant.manage" defaults={{ seats: 4, shape: 'square', posX: 30, posY: 30, status: 'available' }}
              columns={[col.text('name', 'Name'), col.lookup('floorId', 'Floor', 'floors'), col.num('seats', 'Seats'), col.status('status', 'Status')]}
              fields={[{ key: 'name', label: 'Name', required: true }, { key: 'floorId', label: 'Floor', type: 'lookup', lookup: 'floors', required: true },
                { key: 'seats', label: 'Seats', type: 'number' }, { key: 'shape', label: 'Shape', type: 'select', options: ['square', 'round', 'rect'], required: true },
                { key: 'posX', label: 'Position X (px)', type: 'number' }, { key: 'posY', label: 'Position Y (px)', type: 'number' },
                { key: 'status', label: 'Status', type: 'select', options: ['available', 'occupied', 'reserved', 'cleaning'], required: true }]} />
          </div>
        </div>
      )}
      {seatTable && (
        <SeatModal table={seatTable} onClose={() => setSeatTable(null)}
          onSeat={(guests) => navigate(`/pos?table=${seatTable.id}&guests=${guests}`)}
          onReserve={async () => { await api.post(`/restaurant/tables/${seatTable.id}/status`, { status: seatTable.status === 'reserved' ? 'available' : 'reserved' }); setSeatTable(null); reload() }} />
      )}
    </Page>
  )
}

function SeatModal({ table, onSeat, onReserve, onClose }: { table: any; onSeat: (g: number) => void; onReserve: () => void; onClose: () => void }) {
  const [guests, setGuests] = useState(Math.min(2, table.seats))
  return (
    <Modal title={`Table ${table.name}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onReserve}>{table.status === 'reserved' ? 'Clear reservation hold' : 'Mark reserved'}</button>
      <button className="btn btn-primary" onClick={() => onSeat(guests)}>Seat & start order</button>
    </>}>
      <div className="stack">
        <div className="row"><StatusBadge status={table.status} /> <span className="muted">{table.seats} seats</span></div>
        <Field label="Guests">
          <div className="chips">{Array.from({ length: Math.max(table.seats, 8) }, (_, i) => i + 1).map((n) => (
            <button key={n} className={`chip ${guests === n ? 'active' : ''}`} onClick={() => setGuests(n)}>{n}</button>))}</div>
        </Field>
      </div>
    </Modal>
  )
}

