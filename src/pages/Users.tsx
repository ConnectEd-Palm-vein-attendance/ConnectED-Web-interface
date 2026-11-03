// Implements: FR-09, FR-10
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { adminResetPassword, adminUnlock, listAccounts, type AccountRow, type AccountStatus } from '../auth/auth'
import { useAuth } from '../auth/AuthProvider'
import { getSchoolMeta, ROLE_LABEL } from '../data/api'
import { Card, Denied, PageHead } from '../components/ui'
import { fmtShort, fmtStamp } from '../lib/format'

const STATUS: Record<AccountStatus, { label: string; tone: string }> = {
  TEMPORARY_PASSWORD: { label: 'Temporary password', tone: 'watch' },
  ACTIVE: { label: 'Active', tone: 'ok' },
  LOCKED: { label: 'Locked', tone: 'high' },
}

export default function Users() {
  const { user } = useAuth()
  const [rows, setRows] = useState<AccountRow[]>(() => (user?.role === 'ADMIN' ? listAccounts(user) : []))
  const [pending, setPending] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  if (!user || user.role !== 'ADMIN') return <Denied message="Only administrators can manage staff accounts." />
  const refresh = () => setRows(listAccounts(user))
  // the prototype's staff accounts all belong to the admin's home school (the pilot)
  const schoolMeta = getSchoolMeta({ role: user.role, schoolId: user.schoolId, homeSchoolId: user.schoolId })

  return (
    <>
      <PageHead
        title="User accounts"
        sub="Staff who can sign in to the dashboard. Role and class decide what each person sees; learners never have accounts."
      />
      {done && (
        <div className="auth-msg success" role="status" style={{ marginBottom: 16 }}>
          {done}
        </div>
      )}
      <Card>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Password set</th>
                <th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const self = r.email === user.email
                const cls = r.classId ? schoolMeta.classes.find((c) => c.class_id === r.classId)?.name : null
                return (
                  <tr key={r.email}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <b>{r.name}</b>
                      {self && <span className="muted small"> (you)</span>}
                      <div className="muted small">{r.staffId}</div>
                    </td>
                    <td className="small">{r.email}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {ROLE_LABEL[r.role]}
                      {cls && <div className="muted small">{cls}</div>}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span className={`badge ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span>
                      {r.status !== 'LOCKED' && r.failures > 0 && <div className="muted small">{r.failures} failed attempt{r.failures === 1 ? '' : 's'}</div>}
                    </td>
                    <td className="small num" style={{ whiteSpace: 'nowrap' }}>
                      {r.lastSignIn ? fmtStamp(r.lastSignIn) : '–'}
                    </td>
                    <td className="small num" style={{ whiteSpace: 'nowrap' }}>
                      {r.passwordChangedAt ? fmtShort(r.passwordChangedAt) : '–'}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      {pending === r.email ? (
                        <>
                          <button
                            className="btn primary"
                            onClick={() => {
                              adminResetPassword(user, r.email)
                              setPending(null)
                              setDone(`${r.name}'s password was reset. Give them their temporary password; they will choose a new one at sign-in.`)
                              refresh()
                            }}
                          >
                            Confirm reset
                          </button>{' '}
                          <button className="btn" onClick={() => setPending(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          {r.status === 'LOCKED' && (
                            <>
                              <button
                                className="btn"
                                onClick={() => {
                                  adminUnlock(user, r.email)
                                  setDone(`${r.name}'s account was unlocked.`)
                                  refresh()
                                }}
                              >
                                Unlock
                              </button>{' '}
                            </>
                          )}
                          {self ? (
                            <Link className="btn" to="/account">
                              Change password
                            </Link>
                          ) : (
                            <button
                              className="btn"
                              disabled={r.status === 'TEMPORARY_PASSWORD'}
                              title={r.status === 'TEMPORARY_PASSWORD' ? 'Already on the temporary password' : undefined}
                              onClick={() => {
                                setPending(r.email)
                                setDone(null)
                              }}
                            >
                              Reset password
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="note" style={{ marginTop: 16 }}>
        <b>Prototype:</b> accounts are fixed test accounts created with <code>npm run accounts</code>, and their status is kept in this browser only. In the
        CSG platform these are Cognito user-pool accounts: the administrator creates them, a reset emails a code, and role groups are checked again by
        every resolver. Sign-ins, failures, lockouts and resets are recorded in the <Link to="/audit">audit log</Link>.
      </div>
    </>
  )
}
