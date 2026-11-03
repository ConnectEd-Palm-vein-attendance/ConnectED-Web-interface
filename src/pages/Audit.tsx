// Implements: FR-10
import { useMemo, useState } from 'react'
import { listAudit, ROLE_LABEL } from '../data/api'
import { authEventsVersion } from '../auth/auth'
import type { AuditEvent } from '../data/types'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, useApi } from '../components/ui'
import { fmtStamp } from '../lib/format'

const ACTION_LABEL: Record<AuditEvent['action'], { label: string; tone: string }> = {
  ATTENDANCE_CORRECTED: { label: 'Attendance corrected', tone: 'watch' },
  PALM_ENROLLED: { label: 'Palm enrolled', tone: 'ok' },
  CONSENT_RECORDED: { label: 'Consent recorded', tone: 'ok' },
  THRESHOLD_CHANGED: { label: 'Rule changed', tone: 'watch' },
  DUPLICATE_REJECTED: { label: 'Duplicate ignored', tone: 'neutral' },
  ACCESS_DENIED: { label: 'Access denied', tone: 'high' },
  FLAG_STATUS_CHANGED: { label: 'Follow-up updated', tone: 'neutral' },
  TEMPLATE_DEACTIVATED: { label: 'Template deactivated', tone: 'neutral' },
  SIGNED_IN: { label: 'Signed in', tone: 'neutral' },
  SIGN_IN_FAILED: { label: 'Sign-in failed', tone: 'watch' },
  SIGNED_OUT: { label: 'Signed out', tone: 'neutral' },
  PASSWORD_CHANGED: { label: 'Password changed', tone: 'ok' },
  PASSWORD_RESET: { label: 'Password reset', tone: 'watch' },
  ACCOUNT_LOCKED: { label: 'Account locked', tone: 'high' },
  ACCOUNT_UNLOCKED: { label: 'Account unlocked', tone: 'ok' },
}
const PAGE = 60

export default function Audit() {
  const { session } = useSession()
  const q = useApi(['audit', session, authEventsVersion()], () => listAudit(session))
  const [action, setAction] = useState<'ALL' | AuditEvent['action']>('ALL')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter(
      (e) => (action === 'ALL' || e.action === action) && (!s || `${e.actor} ${e.target} ${e.detail}`.toLowerCase().includes(s)),
    )
  }, [q.data, action, search])

  return (
    <>
      <PageHead title="Audit log" sub="Every correction, rule change, enrolment, sign-in and refused request, newest first. Entries are append-only." />
      <Loaded q={q}>
        {(all) => {
          const present = new Set(all.map((e) => e.action))
          return (
            <Card>
              <div className="filters">
                <label className="field">
                  Event
                  <select className="select" value={action} onChange={(e) => { setAction(e.target.value as typeof action); setLimit(PAGE) }}>
                    <option value="ALL">All events ({all.length})</option>
                    {(Object.keys(ACTION_LABEL) as AuditEvent['action'][])
                      .filter((a) => present.has(a))
                      .map((a) => (
                        <option key={a} value={a}>
                          {ACTION_LABEL[a].label} ({all.filter((e) => e.action === a).length})
                        </option>
                      ))}
                  </select>
                </label>
                <label className="field" style={{ flex: '1 1 220px' }}>
                  Search
                  <input className="input" placeholder="Person, learner or detail" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} />
                </label>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Event</th>
                      <th>Who</th>
                      <th>Subject</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, limit).map((e) => (
                      <tr key={e.id}>
                        <td className="small num" style={{ whiteSpace: 'nowrap' }}>
                          {fmtStamp(e.at)}
                        </td>
                        <td>
                          <span className={`badge ${ACTION_LABEL[e.action].tone}`}>{ACTION_LABEL[e.action].label}</span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {e.actor}
                          <div className="muted small">{e.role === 'SYSTEM' ? 'System' : ROLE_LABEL[e.role]}</div>
                        </td>
                        <td>{e.target}</td>
                        <td className="ink-2 small" style={{ minWidth: 220 }}>
                          {e.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && <div className="empty">No events match.</div>}
              </div>
              {rows.length > limit && (
                <div style={{ marginTop: 14, textAlign: 'center' }}>
                  <button className="btn" onClick={() => setLimit((l) => l + PAGE)}>
                    Show more ({rows.length - limit} left)
                  </button>
                </div>
              )}
            </Card>
          )
        }}
      </Loaded>
    </>
  )
}
