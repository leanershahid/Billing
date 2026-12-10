import { Link } from 'react-router-dom'
import { Banknote, ChefHat, ShoppingBag, Store, TrendingUp } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, qs } from '../api/client'
import { useApp } from '../app/AppContext'
import { Page } from '../app/Shell'
import { DataTable, PageHead, Spinner, Stat, StatusBadge, useLoad } from '../components/ui'
import { dateTime, money, num } from '../lib/format'

export const chartColors = { bar: '#5A3825', grid: '#E8DED2', axis: '#786A60', alt: '#C89B6D' }

export function DashboardPage() {
  const { branchId, can, user } = useApp()
  const { data, loading } = useLoad(() => (can('reports.view') ? api.get(`/reports/dashboard${qs({ branchId })}`) : Promise.resolve(null)), [branchId])

  return (
    <Page>
      <PageHead title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${user?.fullName.split(' ')[0]}`}
        sub={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}>
        {can('pos.sell') && <Link to="/pos" className="btn btn-primary btn-lg"><Store aria-hidden="true" /> Open register</Link>}
      </PageHead>
      {!can('reports.view') ? (
        <div className="card card-pad">Use the menu to start selling, manage tables or view the kitchen.</div>
      ) : loading || !data ? <Spinner label="Loading today's numbers…" /> : (
        <div className="stack">
          <div className="grid grid-4">
            <Stat icon={Banknote} label="Sales today" value={money(data.salesToday)} sub={`${data.ordersToday} orders`} />
            <Stat icon={ShoppingBag} label="Average basket" value={money(data.avgBasket)} sub="per completed order" />
            <Stat icon={TrendingUp} tone="success" label="Gross profit today" value={money(data.grossProfitToday)} sub="after cost of goods" />
            <Stat icon={ChefHat} tone={data.expiringBatches > 0 ? 'warning' : undefined} label="Open orders · kitchen" value={`${data.openOrders} · ${data.kitchenQueue}`}
              sub={data.expiringBatches > 0 ? `${data.expiringBatches} batches expire within 3 days` : 'No batches expiring soon'} />
          </div>
          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h3>Last 7 days</h3></div>
              <div className="card-pad" style={{ height: 260 }}>
                <ResponsiveContainer>
                  <BarChart data={data.last7Days}>
                    <CartesianGrid stroke={chartColors.grid} vertical={false} />
                    <XAxis dataKey="date" stroke={chartColors.axis} fontSize={12} tickFormatter={(d) => d.slice(5)} />
                    <YAxis stroke={chartColors.axis} fontSize={12} width={60} />
                    <Tooltip formatter={(v) => money(Number(v))} />
                    <Bar dataKey="total" fill={chartColors.bar} radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h3>Today by hour</h3></div>
              <div className="card-pad" style={{ height: 260 }}>
                <ResponsiveContainer>
                  <BarChart data={data.byHour}>
                    <CartesianGrid stroke={chartColors.grid} vertical={false} />
                    <XAxis dataKey="hour" stroke={chartColors.axis} fontSize={12} tickFormatter={(h) => `${h}:00`} />
                    <YAxis stroke={chartColors.axis} fontSize={12} width={60} />
                    <Tooltip formatter={(v) => money(Number(v))} />
                    <Bar dataKey="total" fill={chartColors.alt} radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <div className="grid grid-3">
            <div className="card">
              <div className="card-head"><h3>Top sellers today</h3></div>
              <DataTable rows={data.topProducts} emptyTitle="No sales yet today" empty="Top sellers appear after the first sale." columns={[
                { key: 'name', header: 'Product' },
                { key: 'qty', header: 'Qty', num: true, render: (r: any) => num(r.qty) },
                { key: 'sales', header: 'Sales', num: true, render: (r: any) => money(r.sales) },
              ]} />
            </div>
            <div className="card">
              <div className="card-head"><h3>Low stock</h3><div className="spacer" /><Link to="/purchasing" className="small">Reorder →</Link></div>
              <DataTable rows={data.lowStock} emptyTitle="Stock looks healthy" empty="Everything is above its reorder level." columns={[
                { key: 'name', header: 'Product' },
                { key: 'qty', header: 'On hand', num: true, render: (r: any) => num(r.qty) },
                { key: 'reorderLevel', header: 'Reorder at', num: true },
              ]} />
            </div>
            <div className="card">
              <div className="card-head"><h3>Preorders due (48h)</h3><div className="spacer" /><Link to="/bakery/preorders" className="small">Calendar →</Link></div>
              <DataTable rows={data.preorders} emptyTitle="No preorders due" empty="Nothing to collect in the next 48 hours." columns={[
                { key: 'customerName', header: 'Customer' },
                { key: 'dueAt', header: 'Due', render: (r: any) => dateTime(r.dueAt) },
                { key: 'status', header: 'Status', render: (r: any) => <StatusBadge status={r.status} /> },
              ]} />
            </div>
          </div>
        </div>
      )}
    </Page>
  )
}
