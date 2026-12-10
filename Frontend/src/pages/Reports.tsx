import { useEffect, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, qs } from '../api/client'
import type { ReportTable } from '../api/types'
import { useApp } from '../app/AppContext'
import { Page } from '../app/Shell'
import { Empty, PageHead, Spinner } from '../components/ui'
import { downloadText, toCsv } from '../lib/csv'
import { addDays, todayIso } from '../lib/format'
import { printHtml } from '../lib/hardware'
import { chartColors } from './Dashboard'

const GROUPS: { title: string; reports: { id: string; label: string; groupBy?: string }[] }[] = [
  { title: 'Sales', reports: [
    { id: 'sales', label: 'By day', groupBy: 'day' }, { id: 'sales', label: 'By hour', groupBy: 'hour' }, { id: 'sales', label: 'By weekday', groupBy: 'weekday' },
    { id: 'sales', label: 'By product', groupBy: 'product' }, { id: 'sales', label: 'By category', groupBy: 'category' }, { id: 'sales', label: 'By cashier', groupBy: 'cashier' },
    { id: 'sales', label: 'By outlet / location', groupBy: 'branch' }, { id: 'sales', label: 'By register', groupBy: 'register' }, { id: 'sales', label: 'By order type', groupBy: 'orderType' },
    { id: 'sales', label: 'By channel', groupBy: 'channel' },
  ] },
  { title: 'Money', reports: [
    { id: 'payments', label: 'Payments' }, { id: 'taxes', label: 'Taxes' }, { id: 'discounts', label: 'Discounts' }, { id: 'refunds-voids', label: 'Refunds & voids' },
    { id: 'cash-variance', label: 'Cash variance' }, { id: 'customer-balances', label: 'Customer balances' }, { id: 'credit-sales', label: 'Credit sales' },
    { id: 'accounting-export', label: 'Accounting journal' },
  ] },
  { title: 'Stock & cost', reports: [
    { id: 'margins', label: 'Margins' }, { id: 'stock-movement', label: 'Stock movement' }, { id: 'expiry', label: 'Expiry' }, { id: 'waste', label: 'Waste' },
    { id: 'shrinkage', label: 'Shrinkage' }, { id: 'supplier-purchases', label: 'Supplier purchases' },
  ] },
  { title: 'Bakery', reports: [{ id: 'production', label: 'Production vs sales' }, { id: 'preorders', label: 'Preorders' }] },
  { title: 'Restaurant', reports: [
    { id: 'tables', label: 'Tables' }, { id: 'kitchen-times', label: 'Kitchen times' }, { id: 'menu-engineering', label: 'Menu engineering' }, { id: 'food-cost', label: 'Food cost %' },
  ] },
  { title: 'Supermarket', reports: [
    { id: 'basket', label: 'Basket analysis' }, { id: 'product-movement', label: 'Product movement' }, { id: 'promotions', label: 'Promotion performance' },
    { id: 'cashiers', label: 'Cashier performance' }, { id: 'lanes', label: 'Checkout lanes' },
  ] },
]

const PIE = ['#5A3825', '#C89B6D', '#8C5A3C', '#6F8F8A', '#B9A68C', '#7C9A5B', '#A86A1E', '#4F6D7A']

export function ReportsPage() {
  const { branches } = useApp()
  const [sel, setSel] = useState(GROUPS[0].reports[0])
  const [from, setFrom] = useState(addDays(todayIso(), -29))
  const [to, setTo] = useState(todayIso())
  const [branch, setBranch] = useState<string>('')
  const [data, setData] = useState<ReportTable | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true); setError('')
    api.get<ReportTable>(`/reports/${sel.id}${qs({ from, to: addDays(to, 1), branchId: branch || undefined, groupBy: sel.groupBy })}`)
      .then(setData).catch((e) => { setError(e.message); setData(null) }).finally(() => setLoading(false))
  }, [sel, from, to, branch])

  const fmt = (v: unknown) => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 })
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString()
    return String(v)
  }
  const numericCol = data ? data.columns.findIndex((_, i) => i > 0 && data.rows.length > 0 && typeof data.rows[0][i] === 'number' && !/qty|orders|count|checks|items|covers/i.test(data.columns[i])) : -1
  const chartIdx = numericCol > 0 ? numericCol : data?.columns.findIndex((_, i) => i > 0 && typeof data?.rows[0]?.[i] === 'number') ?? -1
  const chartData = data && chartIdx > 0 ? data.rows.slice(0, 25).map((r) => ({ name: String(r[0]), value: Number(r[chartIdx]) })) : []

  return (
    <Page>
      <PageHead title="Reports" sub={`${sel.label}${data ? ` — ${data.title}` : ''}`}>
        <input className="input" style={{ width: 150 }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input className="input" style={{ width: 150 }} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select className="input" style={{ width: 160 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">All locations</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="btn" disabled={!data} onClick={() => data && downloadText(`${sel.id}-${sel.groupBy ?? ''}-${from}-${to}.csv`, toCsv(data.columns, data.rows))}><Download /> CSV</button>
        <button className="btn" disabled={!data} onClick={() => data && printHtml(`<div class="big">${data.title}</div><div class="s">${from} – ${to}</div><hr/><table>
          <tr class="b">${data.columns.map((c) => `<td>${c}</td>`).join('')}</tr>${data.rows.map((r) => `<tr>${r.map((v) => `<td>${fmt(v)}</td>`).join('')}</tr>`).join('')}</table>`, { width: '277mm' })}><Printer /> Print</button>
      </PageHead>
      <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0,1fr)', gap: 16 }}>
        <div className="card card-pad" style={{ alignSelf: 'start' }}>
          {GROUPS.map((g) => (
            <div key={g.title} className="mb">
              <div className="nav-title">{g.title}</div>
              {g.reports.map((r) => (
                <button key={r.id + r.label} className={`nav-link ${sel === r ? 'active' : ''}`} style={{ width: '100%', border: 0, background: sel === r ? undefined : 'none', cursor: 'pointer', font: 'inherit' }}
                  onClick={() => setSel(r)}>{r.label}</button>
              ))}
            </div>
          ))}
        </div>
        <div className="stack">
          {loading && <Spinner />}
          {error && <div className="banner danger" role="alert">{error}</div>}
          {data && !loading && (
            <>
              {data.summary && (
                <div className="grid grid-4">
                  {Object.entries(data.summary).map(([k, v]) => (
                    <div key={k} className="card stat"><div className="stat-body"><div className="stat-label">{k}</div><div className="stat-value" style={{ fontSize: 22 }}>{fmt(v)}</div></div></div>
                  ))}
                </div>
              )}
              {data.chart && chartData.length > 0 && (
                <div className="card card-pad" style={{ height: 300 }}>
                  <ResponsiveContainer>
                    {data.chart === 'pie' ? (
                      <PieChart>
                        <Pie data={chartData} dataKey="value" nameKey="name" outerRadius={110} label={(e: any) => e.name}>
                          {chartData.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    ) : (
                      <BarChart data={chartData}>
                        <CartesianGrid stroke={chartColors.grid} vertical={false} />
                        <XAxis dataKey="name" stroke={chartColors.axis} fontSize={11} interval={0} angle={chartData.length > 8 ? -30 : 0} textAnchor={chartData.length > 8 ? 'end' : 'middle'} height={chartData.length > 8 ? 70 : 30} />
                        <YAxis stroke={chartColors.axis} fontSize={12} width={70} />
                        <Tooltip />
                        <Bar dataKey="value" name={data.columns[chartIdx]} fill={chartColors.bar} radius={[5, 5, 0, 0]} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
              <div className="card table-wrap">
                {data.rows.length === 0 ? <Empty title="No data for this period">Try a wider date range or a different location.</Empty> : (
                  <table className="table">
                    <thead><tr>{data.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                    <tbody>{data.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : ''}>{fmt(v)}</td>)}</tr>)}</tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Page>
  )
}
