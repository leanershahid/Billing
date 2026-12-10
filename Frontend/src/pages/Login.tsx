import { useState } from 'react'
import { ShoppingBasket } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { Field, Tabs } from '../components/ui'

export function LoginPage() {
  const { login, loginPin } = useApp()
  const [mode, setMode] = useState<'password' | 'pin'>('password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      if (mode === 'password') await login(email, password)
      else await loginPin(pin)
    } catch (err: any) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="login">
      <form className="card login-card stack" onSubmit={submit}>
        <div className="row" style={{ gap: 12 }}>
          <div className="brand-mark" style={{ width: 44, height: 44 }}><ShoppingBasket /></div>
          <div>
            <h1>Hearth POS</h1>
            <div className="muted">Billing for bakeries, restaurants & supermarkets</div>
          </div>
        </div>
        <Tabs tabs={[{ id: 'password', label: 'Email & password' }, { id: 'pin', label: 'Quick PIN' }]} value={mode} onChange={setMode} />
        {mode === 'password' ? (
          <>
            <Field label="Email"><input className="input input-lg" type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Password"><input className="input input-lg" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          </>
        ) : (
          <>
            <Field label="Cashier PIN">
              <input className="input input-lg mono" type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
            </Field>
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
                <button type="button" key={k} className="btn"
                  onClick={() => setPin((p) => (k === 'C' ? '' : k === '⌫' ? p.slice(0, -1) : p + k))}>{k}</button>
              ))}
            </div>
          </>
        )}
        {error && <div className="banner danger" role="alert">{error}</div>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="muted small" style={{ textAlign: 'center' }}>Customers can order online at <a href="/shop">/shop</a></div>
      </form>
    </div>
  )
}
