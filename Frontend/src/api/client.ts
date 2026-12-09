// Thin fetch wrapper around the .NET API with JWT auth and manager-approval retry.

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export class ApiError extends Error {
  status: number
  code?: string
  data?: unknown
  constructor(status: number, message: string, code?: string, data?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

type ApprovalHandler = (action: string, message: string) => Promise<string | null>
type AuthLostHandler = () => void

let token: string | null = localStorage.getItem('pos.token')
let approvalHandler: ApprovalHandler | null = null
let authLost: AuthLostHandler | null = null

export const auth = {
  get token() { return token },
  set(t: string | null) {
    token = t
    if (t) localStorage.setItem('pos.token', t)
    else localStorage.removeItem('pos.token')
  },
  onApprovalRequired(h: ApprovalHandler) { approvalHandler = h },
  onAuthLost(h: AuthLostHandler) { authLost = h },
}

async function request<T>(method: string, path: string, body?: unknown, approvalId?: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  if (approvalId) headers['X-Approval-Id'] = approvalId

  let res: Response
  try {
    res = await fetch(`${BASE}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'Network unavailable – the server could not be reached', 'offline')
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  let json: any = null
  try { json = text ? JSON.parse(text) : null } catch { json = text }

  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') { authLost?.(); throw new ApiError(401, 'Session expired – please sign in again') }
    const message = (json && (json.error || json.title)) || `Request failed (${res.status})`
    const err = new ApiError(res.status, message, json?.code, json?.data)
    // A manager can approve the action with their PIN; then the same request is retried once.
    if (err.code === 'approval_required' && approvalHandler && !approvalId) {
      const action = (json?.data?.action as string) ?? 'action'
      const id = await approvalHandler(action, message)
      if (id) return request<T>(method, path, body, id)
    }
    throw err
  }
  return json as T
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  del: <T = any>(path: string) => request<T>('DELETE', path),
  /** Download a file (e.g. CSV report) with the auth header. */
  async download(path: string, filename: string) {
    const res = await fetch(`${BASE}/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!res.ok) throw new ApiError(res.status, 'Download failed')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = filename; a.click()
    URL.revokeObjectURL(url)
  },
}

export function qs(params: Record<string, unknown>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
