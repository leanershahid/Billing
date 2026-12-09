// Offline checkout: sales taken while the API is unreachable are queued in localStorage with a
// clientRef (idempotency key) and pushed to /api/pos/sync when the connection returns.
import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { Catalog } from '../api/types'

const QUEUE_KEY = 'pos.offlineQueue'
const CATALOG_KEY = 'pos.catalogCache'

export interface QueuedSale { clientRef: string; createdAt: string; request: any; total: number }

const read = (): QueuedSale[] => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') } catch { return [] } }
const write = (q: QueuedSale[]) => { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); window.dispatchEvent(new Event('pos-queue')) }

export const offlineQueue = {
  list: read,
  add(sale: QueuedSale) { write([...read(), sale]) },
  remove(refs: string[]) { write(read().filter((s) => !refs.includes(s.clientRef))) },
  count: () => read().length,
}

export const catalogCache = {
  save(c: Catalog) { try { localStorage.setItem(CATALOG_KEY, JSON.stringify(c)) } catch { /* quota */ } },
  load(): Catalog | null { try { return JSON.parse(localStorage.getItem(CATALOG_KEY) ?? 'null') } catch { return null } },
}

let syncing = false
export async function syncOfflineSales(): Promise<{ synced: number; failed: { clientRef: string; error: string }[] }> {
  const queue = read()
  if (queue.length === 0 || syncing) return { synced: 0, failed: [] }
  syncing = true
  try {
    const results = await api.post<{ clientRef: string; ok: boolean; error?: string }[]>('/pos/sync', queue.map((q) => q.request))
    const ok = results.filter((r) => r.ok).map((r) => r.clientRef)
    offlineQueue.remove(ok)
    return { synced: ok.length, failed: results.filter((r) => !r.ok).map((r) => ({ clientRef: r.clientRef, error: r.error ?? 'Failed' })) }
  } finally {
    syncing = false
  }
}

/** Online status + pending count; automatically syncs when the browser comes back online. */
export function useConnectivity() {
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState(offlineQueue.count())
  useEffect(() => {
    const update = () => setPending(offlineQueue.count())
    const goOnline = () => { setOnline(true); syncOfflineSales().then(update).catch(() => {}) }
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    window.addEventListener('pos-queue', update)
    const timer = setInterval(() => {
      if (navigator.onLine && offlineQueue.count() > 0) syncOfflineSales().then(update).catch(() => {})
    }, 30000)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('pos-queue', update)
      clearInterval(timer)
    }
  }, [])
  return { online, pending, setOnline }
}
