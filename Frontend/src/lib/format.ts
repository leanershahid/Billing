// Money is shown in Indian Rupees (₹) with Indian digit grouping (1,00,000) by default.
// The currency comes from Settings → Business & POS → Currency code.
let currency = 'INR'
let locale = 'en-IN'
export function setCurrency(c: string) {
  currency = (c || 'INR').toUpperCase()
  locale = currency === 'INR' ? 'en-IN' : navigator.language || 'en-IN'
}

export const money = (v: number | null | undefined) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(v ?? 0))

export const num = (v: number | null | undefined, digits = 2) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(Number(v ?? 0))

export const date = (v?: string | null) => (v ? new Date(v).toLocaleDateString() : '')
export const dateTime = (v?: string | null) =>
  v ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''
export const time = (v?: string | null) => (v ? new Date(v).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '')

export const label = (s?: string | null) => (s ? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '')

export const todayIso = () => new Date().toISOString().slice(0, 10)
export const addDays = (iso: string, days: number) => {
  const d = new Date(iso); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10)
}
export const minutesSince = (v?: string | null) => (v ? Math.floor((Date.now() - new Date(v).getTime()) / 60000) : 0)

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))

export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

export function statusTone(status?: string): string {
  switch (status) {
    case 'completed': case 'paid': case 'received': case 'ready': case 'done': case 'resolved': case 'available': case 'sent': case 'collected': case 'delivered':
      return 'success'
    case 'held': case 'pending': case 'partial': case 'in_progress': case 'preparing': case 'draft': case 'ordered': case 'reserved': case 'queued': case 'cleaning':
      return 'warning'
    case 'voided': case 'cancelled': case 'refunded': case 'failed': case 'unpaid': case 'no_show':
      return 'danger'
    case 'open': case 'fired': case 'occupied': case 'confirmed': case 'in_transit': case 'accepted':
      return 'info'
    default:
      return 'neutral'
  }
}
