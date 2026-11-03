import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { passwordProblem } from '../auth/accounts'
import { homeFor } from '../data/roles'
import { AuthShell } from '../components/AuthShell'
import { useAuth } from '../state/auth'

/** Standalone page: shown full-screen when a password change is forced, and also reachable voluntarily. */
export default function ChangePassword() {
  const { user, changeOwnPassword, signOut } = useAuth()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!user) return null
  const forced = user.mustChangePassword

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (user == null) return
    const problem = passwordProblem(next, user.email)
    if (problem) return setError(problem)
    if (next !== again) return setError('The new passwords do not match.')
    setBusy(true)
    try {
      await changeOwnPassword(current, next)
      navigate(homeFor(user.role), { replace: true })
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <AuthShell>
        <h1>{forced ? 'Set a new password' : 'Change password'}</h1>
        <p className="muted">
          {forced ? 'Your account was set up with a temporary password. Choose your own before continuing.' : `Signed in as ${user.email}.`}
        </p>
        <form onSubmit={submit} className="auth-form">
          <label className="field">
            {forced ? 'Temporary password' : 'Current password'}
            <input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus />
          </label>
          <label className="field">
            New password
            <input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
            <span className="hint">At least 10 characters, with a letter and a number.</span>
          </label>
          <label className="field">
            Repeat new password
            <input className="input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="auth-actions">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save password'}
            </button>
            {forced ? (
              <button type="button" className="btn" onClick={() => signOut()}>
                Sign out
              </button>
            ) : (
              <Link className="btn" to={homeFor(user.role)}>
                Cancel
              </Link>
            )}
          </div>
        </form>
    </AuthShell>
  )
}
