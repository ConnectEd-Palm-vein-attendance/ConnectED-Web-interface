import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff, Info } from 'lucide-react'
import { DEMO_PASSWORD } from '../auth/accounts'
import { homeFor, ROLE_LABEL } from '../data/roles'
import type { Role } from '../data/types'
import { AuthShell } from '../components/AuthShell'
import { useAuth } from '../state/auth'

const DEMO: { email: string; role: Role }[] = [
  { email: 'sysadmin@connected.demo', role: 'SYSTEM_ADMIN' },
  { email: 'schooladmin@mwangaza.demo', role: 'SCHOOL_ADMIN' },
  { email: 'headteacher@mwangaza.demo', role: 'HEAD_TEACHER' },
  { email: 'teacher@mwangaza.demo', role: 'CLASS_TEACHER' },
  { email: 'counsellor@mwangaza.demo', role: 'COUNSELLOR' },
  { email: 'schooladmin@baraka.demo', role: 'SCHOOL_ADMIN' },
]

export default function Login() {
  const { user, ready, notice, signIn } = useAuth()
  const loc = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (user) {
    const from = (loc.state as { from?: string } | null)?.from
    return <Navigate to={from && from !== '/login' ? from : homeFor(user.role)} replace />
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(await signIn(email, password))
    setBusy(false)
  }

  return (
    <AuthShell>
        <h1>Sign in</h1>
        <p className="muted">Use the account your school or system administrator set up for you.</p>

        {notice && !error && (
          <div className="note" role="status">
            {notice}
          </div>
        )}
        <form onSubmit={submit} className="auth-form">
          <label className="field">
            Email
            <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </label>
          <label className="field">
            Password
            <span className="pw">
              <input
                className="input"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="button" className="btn icon" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <button className="btn primary" type="submit" disabled={busy || !ready}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="small muted auth-help">Forgot your password? Ask your administrator to reset it.</p>

        {import.meta.env.DEV && (
        <details className="demo-box">
          <summary>
            <Info size={14} /> Demo accounts (prototype only)
          </summary>
          <p className="small muted">
            Seeded into the database by npm run db:seed, development builds only. Password for all: <code>{DEMO_PASSWORD}</code>
          </p>
          <ul>
            {DEMO.map((d) => (
              <li key={d.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(d.email)
                    setPassword(DEMO_PASSWORD)
                    setError(null)
                  }}
                >
                  <strong>{ROLE_LABEL[d.role]}</strong>
                  <span>{d.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
        )}
    </AuthShell>
  )
}
