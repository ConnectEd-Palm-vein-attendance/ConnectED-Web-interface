// Implements: FR-09
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Fingerprint, Info } from 'lucide-react'
import { canResetThisBrowser, completeNewPassword, POLICY, resetThisBrowser, signIn, signOutNotice, type Challenge, type AuthUser } from '../auth/auth'
import { useAuth } from '../auth/AuthProvider'
import { allRulesMet, NewPasswordFields, PasswordInput } from '../auth/PasswordFields'
import { getMeta } from '../data/api'

const meta = getMeta()
type Step = { kind: 'sign-in' } | { kind: 'new-password'; challenge: Challenge; user: AuthUser } | { kind: 'forgot' }

export default function SignIn() {
  const { user, signedIn } = useAuth()
  const navigate = useNavigate()
  const loc = useLocation()
  const from = (loc.state as { from?: string } | null)?.from

  const [step, setStep] = useState<Step>({ kind: 'sign-in' })
  const [notice] = useState(() => signOutNotice())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetDone, setResetDone] = useState(false)

  if (user) return <Navigate to={from && from !== '/sign-in' ? from : '/'} replace />

  const finish = (u: AuthUser) => {
    signedIn(u)
    navigate(from && from !== '/sign-in' ? from : '/', { replace: true })
  }

  async function onSignIn(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await signIn(email, password)
    setBusy(false)
    if (r.status === 'SIGNED_IN') return finish(r.user)
    if (r.status === 'NEW_PASSWORD_REQUIRED') {
      setPassword('')
      setStep({ kind: 'new-password', challenge: r.challenge, user: r.user })
      return
    }
    setPassword('')
    setError(r.message)
  }

  async function onNewPassword(e: FormEvent) {
    e.preventDefault()
    if (step.kind !== 'new-password') return
    setBusy(true)
    setError(null)
    const r = await completeNewPassword(step.challenge, pw, confirm)
    setBusy(false)
    if (r.status === 'SIGNED_IN') return finish(r.user)
    if (r.status === 'NEW_PASSWORD_REQUIRED') return
    setError(r.message)
    if (r.message.startsWith('This step timed out')) {
      setStep({ kind: 'sign-in' })
      setPw('')
      setConfirm('')
    }
  }

  const back = () => {
    setStep({ kind: 'sign-in' })
    setError(null)
    setPw('')
    setConfirm('')
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark">
            <Fingerprint size={20} />
          </div>
          <div>
            <strong>ConnectEd</strong>
            <span>Attendance analytics · {meta.network} schools</span>
          </div>
        </div>

        {step.kind === 'sign-in' && (
          <form onSubmit={onSignIn} className="auth-form" noValidate>
            <h1>Sign in</h1>
            <p className="ink-2">Use the school email and password you were given.</p>
            {notice && !error && (
              <div className="auth-msg info" role="status">
                <Info size={16} aria-hidden /> {notice}
              </div>
            )}
            {resetDone && !error && (
              <div className="auth-msg info" role="status">
                <Info size={16} aria-hidden /> Test accounts reset. Sign in with your temporary password.
              </div>
            )}
            {error && (
              <div className="auth-msg error" role="alert">
                {error}
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
            <button className="btn primary block" type="submit" disabled={busy || !email.trim() || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setStep({ kind: 'forgot' })
                setError(null)
              }}
            >
              Forgot your password?
            </button>
          </form>
        )}

        {step.kind === 'new-password' && (
          <form onSubmit={onNewPassword} className="auth-form" noValidate>
            <h1>Choose your password</h1>
            <p className="ink-2">
              Welcome, {step.user.name}. You signed in with a temporary password. Choose your own to continue; nobody else, including the administrator,
              will know it.
            </p>
            {error && (
              <div className="auth-msg error" role="alert">
                {error}
              </div>
            )}
            <NewPasswordFields email={step.user.email} pw={pw} confirm={confirm} setPw={setPw} setConfirm={setConfirm} autoFocus />
            <button className="btn primary block" type="submit" disabled={busy || !allRulesMet(pw, confirm, step.user.email)}>
              {busy ? 'Saving…' : 'Save and continue'}
            </button>
            <button type="button" className="link-btn" onClick={back}>
              <ArrowLeft size={14} aria-hidden /> Back to sign in
            </button>
          </form>
        )}

        {step.kind === 'forgot' && (
          <div className="auth-form">
            <h1>Forgot your password?</h1>
            <p className="ink-2">
              Ask the school's ConnectEd administrator to reset it. They will give you a temporary password, and you will choose a new one the next time
              you sign in.
            </p>
            <p className="muted small">
              After {POLICY.maxFailures} wrong passwords in a row the account locks for {POLICY.lockMinutes} minutes. The administrator can also unlock it.
            </p>
            <button type="button" className="btn block" onClick={back}>
              <ArrowLeft size={16} aria-hidden /> Back to sign in
            </button>
          </div>
        )}
      </div>

      <div className="auth-foot">
        <p>
          Prototype on synthetic data. Accounts are temporary test accounts, and sessions end after {POLICY.idleMinutes} minutes without activity or
          when you close the tab.
        </p>
        {step.kind === 'sign-in' &&
          canResetThisBrowser &&
          (confirmReset ? (
            <p>
              Forget every password chosen in this browser?{' '}
              <button
                type="button"
                className="link-btn inline"
                onClick={() => {
                  resetThisBrowser()
                  setConfirmReset(false)
                  setResetDone(true)
                  setError(null)
                }}
              >
                Yes, reset
              </button>{' '}
              ·{' '}
              <button type="button" className="link-btn inline" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </p>
          ) : (
            <button type="button" className="link-btn inline" onClick={() => setConfirmReset(true)}>
              Reset test accounts in this browser
            </button>
          ))}
      </div>
    </div>
  )
}
