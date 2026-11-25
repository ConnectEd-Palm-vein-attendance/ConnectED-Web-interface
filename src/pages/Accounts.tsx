import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Copy, KeyRound, Power, UserPlus } from 'lucide-react'
import { canManage, createAccount, listAccounts, listClasses, listEvents, resetPassword, setActive, type AccountEvent, type PublicAccount } from '../auth/accounts'
import { getMeta } from '../data/api'
import { schoolById, SCHOOLS } from '../data/schools'
import { CREATABLE_ROLES, ROLE_BLURB, ROLE_LABEL, can } from '../data/roles'
import type { Role } from '../data/types'
import { useAuth } from '../state/auth'
import { Card, Denied, PageHead } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { fmtLong } from '../lib/format'

const meta = getMeta()

function Reveal({ email, password, onDone }: { email: string; password: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="note reveal" role="status">
      <strong>Temporary password for {email}</strong>
      <div className="reveal-row">
        <code>{password}</code>
        <button
          className="btn"
          onClick={() => {
            navigator.clipboard?.writeText(password).then(() => setCopied(true), () => undefined)
          }}
        >
          <Copy size={14} /> {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="btn" onClick={onDone}>
          Done
        </button>
      </div>
      <span className="small">Shown once. Share it privately; the user must choose a new password at first sign-in.</span>
    </div>
  )
}

export default function Accounts() {
  const { user, refresh } = useAuth()
  const [accounts, setAccounts] = useState<PublicAccount[] | null>(null)
  const [events, setEvents] = useState<AccountEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [reveal, setReveal] = useState<{ email: string; password: string } | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const roles = user ? CREATABLE_ROLES[user.role] : []
  const [role, setRole] = useState<Role>(roles[0] ?? 'HEAD_TEACHER')
  const [classId, setClassId] = useState('')
  const [schoolId, setSchoolId] = useState(SCHOOLS[0].school_id)
  const [busy, setBusy] = useState(false)
  const [synced, setSynced] = useState<Awaited<ReturnType<typeof listClasses>>>([])

  const allowed = !!user && can(user.role, 'accounts')
  const load = useCallback(async () => {
    try {
      const [a, e, c] = await Promise.all([listAccounts(), listEvents(), listClasses()])
      setSynced(c)
      setAccounts(a)
      setEvents(e)
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])
  useEffect(() => {
    if (allowed) void load()
  }, [allowed, load])

  if (!user || !can(user.role, 'accounts')) return <Denied message="Account management is for school and system administrators." />
  const actor: PublicAccount = user
  const bump = () => {
    void load()
    refresh()
  }

  // the school's synced classes; a school that hasn't synced yet offers the demo ones
  const targetSchool = actor.role === 'SYSTEM_ADMIN' ? schoolId : actor.schoolId
  const own = synced.filter((c) => c.schoolId === targetSchool)
  const classOptions = own.length ? own : meta.classes.map((c) => ({ classId: c.class_id, name: c.name }))
  const className = (id: string | null) => synced.find((c) => c.classId === id)?.name ?? meta.classes.find((c) => c.class_id === id)?.name ?? id ?? ''

  async function create(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const r = await createAccount({ name, email, role, classId: role === 'CLASS_TEACHER' ? classId : null, schoolId })
      setReveal({ email: r.account.email, password: r.password })
      setName('')
      setEmail('')
      setClassId('')
      bump()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  async function act(fn: () => void | Promise<unknown>) {
    setError(null)
    try {
      await fn()
      bump()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const scopeOf = (a: PublicAccount) => (a.role === 'SYSTEM_ADMIN' ? 'All schools' : a.role === 'CLASS_TEACHER' ? className(a.classId) : (schoolById(a.schoolId ?? '')?.name ?? a.schoolId ?? ''))

  return (
    <>
      <PageHead
        title="Accounts"
        sub={actor.role === 'SYSTEM_ADMIN' ? 'Create and manage sign-ins for every school and the platform.' : `Create and manage staff sign-ins for ${schoolById(actor.schoolId ?? '')?.name ?? 'your school'}.`}
      />
      <div className="grid">
        {reveal && <Reveal {...reveal} onDone={() => setReveal(null)} />}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="two-one">
          <Card title="People with access" sub={accounts ? `${accounts.length} account${accounts.length === 1 ? '' : 's'}` : 'Loading…'}>
            <DataTable
              label="People with access"
              rows={accounts ?? []}
              rowKey={(a) => a.id}
              searchPlaceholder="Search names, emails or schools"
              pageSize={10}
              defaultSort={{ id: 'name', dir: 'asc' }}
              columns={[
                {
                  id: 'name',
                  header: 'Name',
                  value: (a) => a.name,
                  cell: (a) => (
                    <>
                      <strong>{a.name}</strong>
                      <div className="muted small">{a.email}</div>
                    </>
                  ),
                },
                { id: 'email', header: 'Email', hidden: true, value: (a) => a.email },
                { id: 'role', header: 'Role', filter: 'select', value: (a) => ROLE_LABEL[a.role] },
                { id: 'scope', header: 'Scope', filter: 'select', value: (a) => scopeOf(a), cell: (a) => <span className="small">{scopeOf(a)}</span> },
                {
                  id: 'status',
                  header: 'Status',
                  filter: 'select',
                  value: (a) => (!a.active ? 'Disabled' : a.mustChangePassword ? 'Awaiting first sign-in' : 'Active'),
                  cell: (a) => (!a.active ? <span className="badge neutral">Disabled</span> : a.mustChangePassword ? <span className="badge watch">Awaiting first sign-in</span> : <span className="badge ok">Active</span>),
                },
                { id: 'last', header: 'Last sign-in', value: (a) => a.lastLoginAt ?? '', cell: (a) => <span className="small">{a.lastLoginAt ? fmtLong(a.lastLoginAt.slice(0, 10)) : 'Never'}</span> },
                {
                  id: 'actions',
                  header: <span className="visually-hidden">Actions</span>,
                  always: true,
                  noCsv: true,
                  cell: (a) =>
                    a.id === actor.id ? (
                      <span className="muted small">You</span>
                    ) : (
                      canManage(actor, a) && (
                        <span className="row-actions">
                          <button className="btn" title="Issue a new temporary password" onClick={() => act(async () => setReveal({ email: a.email, password: await resetPassword(a.id) }))}>
                            <KeyRound size={14} /> Reset
                          </button>
                          <button className="btn" onClick={() => act(() => setActive(a.id, !a.active))}>
                            <Power size={14} /> {a.active ? 'Disable' : 'Enable'}
                          </button>
                        </span>
                      )
                    ),
                },
              ]}
            />
          </Card>

          <div className="stack">
            <Card title="Add an account" sub="They get a temporary password and must replace it at first sign-in.">
              <form className="auth-form" onSubmit={create}>
                <label className="field">
                  Full name
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
                </label>
                <label className="field">
                  Email
                  <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <label className="field">
                  Role
                  <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                  <span className="hint">{ROLE_BLURB[role]}</span>
                </label>
                {actor.role === 'SYSTEM_ADMIN' && role !== 'SYSTEM_ADMIN' && (
                  <label className="field">
                    School
                    <select
                      className="select"
                      value={schoolId}
                      onChange={(e) => {
                        setSchoolId(e.target.value)
                        setClassId('')
                      }}
                    >
                      {SCHOOLS.map((sc) => (
                        <option key={sc.school_id} value={sc.school_id}>
                          {sc.name} · {sc.county}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {role === 'CLASS_TEACHER' && (
                  <label className="field">
                    Assigned class
                    <select className="select" value={classId} onChange={(e) => setClassId(e.target.value)} required>
                      <option value="">Choose a class…</option>
                      {classOptions.map((c) => (
                        <option key={c.classId} value={c.classId}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button className="btn primary" type="submit" disabled={busy}>
                  <UserPlus size={16} /> Create account
                </button>
              </form>
            </Card>
            <Card title="Recent account activity">
              {events.length === 0 ? (
                <p className="muted small">Nothing yet.</p>
              ) : (
                <ul className="events">
                  {events.map((e, i) => (
                    <li key={i}>
                      <strong>{e.action.replace(/_/g, ' ').toLowerCase()}</strong> · {e.target}
                      <div className="muted small">
                        {e.actor} · {new Date(e.at).toLocaleString()}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  )
}
