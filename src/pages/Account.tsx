// Implements: FR-09
import { useState, type FormEvent } from 'react'
import { changePassword, POLICY } from '../auth/auth'
import { useAuth } from '../auth/AuthProvider'
import { allRulesMet, NewPasswordFields, PasswordInput } from '../auth/PasswordFields'
import { getMeta, getSchoolMeta, ROLE_LABEL } from '../data/api'
import { Card, PageHead } from '../components/ui'

const meta = getMeta()

export default function Account() {
  const { user, signOut } = useAuth()
  const [current, setCurrent] = useState('')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  if (!user) return null
  const schoolMeta = getSchoolMeta({ role: user.role, schoolId: user.schoolId, homeSchoolId: user.schoolId })
  const className = user.classId ? schoolMeta.classes.find((c) => c.class_id === user.classId)?.name : null

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!user) return
    setBusy(true)
    setMsg(null)
    const problem = await changePassword(user, current, pw, confirm)
    setBusy(false)
    if (problem) {
      // Too many wrong current passwords: the account is now locked, so end this session too.
      if (problem.locked) return signOut('LOCKED')
      setCurrent('')
      return setMsg({ ok: false, text: problem.message })
    }
    setCurrent('')
    setPw('')
    setConfirm('')
    setMsg({ ok: true, text: 'Password changed. Use the new one next time you sign in.' })
  }

  return (
    <>
      <PageHead title="Your account" sub="Who you are signed in as, and what that lets you see." />
      <div className="grid two">
        <Card title="Signed in as">
          <dl className="facts">
            <dt>Name</dt>
            <dd>{user.name}</dd>
            <dt>Email</dt>
            <dd>{user.email}</dd>
            <dt>Role</dt>
            <dd>{ROLE_LABEL[user.role]}</dd>
            {className && (
              <>
                <dt>Assigned class</dt>
                <dd>{className}</dd>
              </>
            )}
            <dt>{user.role === 'ADMIN' ? 'Organisation' : 'School'}</dt>
            <dd>{user.role === 'ADMIN' ? `${meta.network} · all ${meta.schools.length} schools` : schoolMeta.school.name}</dd>
          </dl>
          <p className="muted small" style={{ marginTop: 14 }}>
            Your role and class come from your account and can only be changed by an administrator. Sessions end after {POLICY.idleMinutes} minutes
            without activity, after {POLICY.maxHours} hours, or when you close this tab.
          </p>
        </Card>

        <Card title="Change password">
          <form onSubmit={onSubmit} className="auth-form" noValidate>
            {msg && (
              <div className={`auth-msg ${msg.ok ? 'success' : 'error'}`} role={msg.ok ? 'status' : 'alert'}>
                {msg.text}
              </div>
            )}
            <PasswordInput label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
            <NewPasswordFields email={user.email} pw={pw} confirm={confirm} setPw={setPw} setConfirm={setConfirm} />
            <div>
              <button className="btn primary" type="submit" disabled={busy || !current || !allRulesMet(pw, confirm, user.email)}>
                {busy ? 'Saving…' : 'Change password'}
              </button>
            </div>
          </form>
        </Card>
      </div>
    </>
  )
}
