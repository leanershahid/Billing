import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, auth } from '../api/client'
import type { Branch, Register, UserProfile } from '../api/types'
import { setCurrency } from '../lib/format'
import { AlertTriangle, CheckCircle2, Info, ShieldCheck, X } from 'lucide-react'
import { Modal, Field, Spinner } from '../components/ui'

type Toast = { id: number; text: string; tone?: 'error' | 'success' }

interface AppState {
  user: UserProfile | null
  settings: Record<string, any>
  branches: Branch[]
  registers: Register[]
  branchId: string | null
  registerId: string | null
  setBranchId(id: string): void
  setRegisterId(id: string | null): void
  can(permission: string): boolean
  login(email: string, password: string): Promise<void>
  loginPin(pin: string): Promise<void>
  logout(): void
  toast(text: string, tone?: 'error' | 'success'): void
  reloadSettings(): Promise<void>
}

const Ctx = createContext<AppState>(null as unknown as AppState)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [ready, setReady] = useState(false)
  const [settings, setSettings] = useState<Record<string, any>>({})
  const [branches, setBranches] = useState<Branch[]>([])
  const [registers, setRegisters] = useState<Register[]>([])
  const [branchId, setBranchIdState] = useState<string | null>(localStorage.getItem('pos.branch'))
  const [registerId, setRegisterIdState] = useState<string | null>(localStorage.getItem('pos.register'))
  const [toasts, setToasts] = useState<Toast[]>([])
  const [approval, setApproval] = useState<{ action: string; message: string; resolve: (id: string | null) => void } | null>(null)

  const toast = useCallback((text: string, tone?: 'error' | 'success') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const reloadSettings = useCallback(async () => {
    const [s, b, r] = await Promise.all([
      api.get('/settings'),
      api.get('/branches?pageSize=200'),
      api.get('/registers?pageSize=200'),
    ])
    setSettings(s)
    setCurrency(s?.business?.currency ?? 'INR')
    setBranches(b.items)
    setRegisters(r.items)
    setBranchIdState((cur) => cur && b.items.some((x: Branch) => x.id === cur) ? cur : b.items[0]?.id ?? null)
  }, [])

  const bootstrap = useCallback(async () => {
    try {
      const me = await api.get<UserProfile>('/auth/me')
      setUser(me)
      await reloadSettings()
      if (me.branchId) setBranchIdState((cur) => cur ?? me.branchId!)
    } catch {
      auth.set(null)
      setUser(null)
    } finally {
      setReady(true)
    }
  }, [reloadSettings])

  useEffect(() => {
    auth.onAuthLost(() => { auth.set(null); setUser(null) })
    auth.onApprovalRequired((action, message) => new Promise((resolve) => setApproval({ action, message, resolve })))
    if (auth.token) bootstrap()
    else setReady(true)
  }, [bootstrap])

  const login = async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password })
    auth.set(res.token)
    await bootstrap()
  }
  const loginPin = async (pin: string) => {
    const res = await api.post('/auth/login', { pin })
    auth.set(res.token)
    await bootstrap()
  }
  const logout = () => { auth.set(null); setUser(null) }
  const can = (p: string) => !!user && (user.permissions.includes('*') || user.permissions.includes(p))

  const setBranchId = (id: string) => { localStorage.setItem('pos.branch', id); setBranchIdState(id) }
  const setRegisterId = (id: string | null) => {
    if (id) localStorage.setItem('pos.register', id); else localStorage.removeItem('pos.register')
    setRegisterIdState(id)
  }

  if (!ready) return <div className="login"><Spinner label="Starting Hearth POS…" /></div>

  return (
    <Ctx.Provider value={{ user, settings, branches, registers, branchId, registerId, setBranchId, setRegisterId, can, login, loginPin, logout, toast, reloadSettings }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => {
          const Icon = t.tone === 'error' ? AlertTriangle : t.tone === 'success' ? CheckCircle2 : Info
          return (
            <div key={t.id} className={`toast ${t.tone ?? ''}`} role={t.tone === 'error' ? 'alert' : 'status'}>
              <Icon aria-hidden="true" /><span style={{ flex: 1 }}>{t.text}</span>
              <button className="btn btn-ghost btn-sm icon-btn" style={{ color: 'inherit', minHeight: 24, width: 24 }} aria-label="Dismiss"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><X /></button>
            </div>
          )
        })}
      </div>
      {approval && (
        <ApprovalDialog
          action={approval.action}
          message={approval.message}
          onDone={(id) => { approval.resolve(id); setApproval(null) }}
        />
      )}
    </Ctx.Provider>
  )
}

/** Manager enters their PIN to authorise one sensitive action (void, refund, discount, price override…). */
function ApprovalDialog({ action, message, onDone }: { action: string; message: string; onDone: (id: string | null) => void }) {
  const [pin, setPin] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])
  const submit = async () => {
    setBusy(true); setError('')
    try {
      const res = await api.post('/auth/approve', { pin, action, reason })
      onDone(res.approvalId)
    } catch (e: any) {
      setError(e.message)
    } finally { setBusy(false) }
  }
  return (
    <Modal title={<><ShieldCheck size={20} aria-hidden="true" /> Manager approval</>} onClose={() => onDone(null)}
      footer={<><button className="btn" onClick={() => onDone(null)}>Cancel</button>
        <button className="btn btn-primary" disabled={!pin || busy} onClick={submit}>{busy ? 'Checking…' : 'Approve'}</button></>}>
      <div className="stack">
        <div className="banner"><AlertTriangle aria-hidden="true" />{message}</div>
        <Field label="Manager PIN">
          <input ref={inputRef} className="input input-lg mono" type="password" inputMode="numeric" value={pin}
            onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pin && submit()} />
        </Field>
        <Field label="Reason (optional)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {error && <div className="banner danger" role="alert">{error}</div>}
      </div>
    </Modal>
  )
}
