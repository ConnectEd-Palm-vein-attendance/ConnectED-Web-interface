// Implements: FR-09
import { useId, useState } from 'react'
import { Check, Eye, EyeOff, X } from 'lucide-react'
import { checkNewPassword } from './auth'

/** Password input with a show/hide toggle. */
export function PasswordInput({
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: 'current-password' | 'new-password'
  autoFocus?: boolean
}) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pw-wrap">
        <input
          id={id}
          className="input"
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          required
        />
        <button type="button" className="pw-toggle" onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  )
}

/** New password + confirmation with the rules checked as the person types. */
export function NewPasswordFields({
  email,
  pw,
  confirm,
  setPw,
  setConfirm,
  autoFocus,
}: {
  email: string
  pw: string
  confirm: string
  setPw: (v: string) => void
  setConfirm: (v: string) => void
  autoFocus?: boolean
}) {
  const checks = checkNewPassword(pw, confirm, email)
  return (
    <>
      <PasswordInput label="New password" value={pw} onChange={setPw} autoComplete="new-password" autoFocus={autoFocus} />
      <PasswordInput label="Type it again" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      <ul className="checklist" aria-label="Password rules">
        {checks.map((c) => (
          <li key={c.label} className={c.ok ? 'ok' : undefined}>
            {c.ok ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
            {c.label}
            <span className="visually-hidden">{c.ok ? ' (done)' : ' (not yet)'}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const allRulesMet = (pw: string, confirm: string, email: string) => checkNewPassword(pw, confirm, email).every((c) => c.ok)
