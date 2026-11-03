// Implements: NFR-04, DR-Guardian-Consent-Gating, DR-Data-Retention-Policy
import { Link } from 'react-router-dom'
import { getEnrolment } from '../data/api'
import { useSession } from '../state/session'
import { Card, Denied, Loaded, PageHead, Swatch, Tile, useApi } from '../components/ui'
import { fmtDay, fmtLong, pct } from '../lib/format'

const SEGMENTS = [
  { key: 'palm', label: 'Palm enrolled', color: 'var(--s-palm)' },
  { key: 'grantedNotEnrolled', label: 'Consent given, not enrolled', color: 'var(--s-manual)' },
  { key: 'declined', label: 'Consent declined: QR card', color: 'var(--s-qr)' },
  { key: 'pending', label: 'Consent pending', color: 'var(--s-context)' },
] as const

export default function Enrolment() {
  const { session } = useSession()
  const q = useApi(['enrolment', session], () => getEnrolment(session))
  if (session.role !== 'ADMIN') return <Denied message="Enrolment and consent records are for administrators only." />

  return (
    <>
      <PageHead
        title="Enrolment & consent"
        sub="Palm enrolment happens only after a guardian's consent is recorded (Data Protection Act 2019). Learners without consent use a QR card."
      />
      <Loaded q={q}>
        {(e) => (
          <>
            <div className="grid tiles">
              <Tile label="Palm enrolled" value={e.palm} unit={` of ${e.total}`} sub={pct((e.palm / e.total) * 100, 0) + ' of learners on roll'} />
              <Tile label="Consent given" value={e.granted} sub={`${e.granted - e.palm} still to enrol`} />
              <Tile label="Consent declined" value={e.declined} sub="Use QR card only" />
              <Tile label="Consent pending" value={e.pending} alert={e.pending > 0} sub="Follow up with guardians" />
            </div>

            <div className="grid two-one">
              <Card title="By class">
                <div className="legend" style={{ marginBottom: 12 }}>
                  {SEGMENTS.map((s) => (
                    <span key={s.key}>
                      <Swatch color={s.color} /> {s.label}
                    </span>
                  ))}
                </div>
                <div className="bars">
                  {e.byClass.map((c) => (
                    <div className="bar-row" key={c.class_id}>
                      <span>{c.name}</span>
                      <span className="bar-track" style={{ height: 18 }} role="img" aria-label={`${c.name}: ${c.palm} enrolled of ${c.total}`}>
                        {SEGMENTS.map((s) =>
                          c[s.key] > 0 ? (
                            <span key={s.key} className="bar-fill" title={`${s.label}: ${c[s.key]}`} style={{ width: `${(c[s.key] / c.total) * 100}%`, background: s.color, borderRadius: 0 }} />
                          ) : null,
                        )}
                      </span>
                      <span className="v">
                        {c.palm}/{c.total}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="table-wrap" style={{ marginTop: 16 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Class</th>
                        {SEGMENTS.map((s) => (
                          <th key={s.key} className="r">
                            {s.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {e.byClass.map((c) => (
                        <tr key={c.class_id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{c.name}</td>
                          {SEGMENTS.map((s) => (
                            <td key={s.key} className="r">
                              {c[s.key]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card title="Needs action" sub={`${e.action.length} learners`}>
                <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <table>
                    <tbody>
                      {e.action.map((a) => (
                        <tr key={a.student.student_id}>
                          <td>
                            <Link className="learner-name" to={`/learners/${a.student.student_id}`}>
                              {a.student.first_name} {a.student.last_name}
                            </Link>
                            <div className="muted small">
                              {a.className} · {a.need}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
            {e.leavers.length > 0 && (
              <div className="stack">
                <Card title="Left the school" sub="Templates are deactivated, not deleted, so the audit trail survives but the palm can no longer be matched (data retention policy).">
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Learner</th>
                          <th>Class</th>
                          <th>Left on</th>
                          <th>Palm template</th>
                        </tr>
                      </thead>
                      <tbody>
                        {e.leavers.map((x) => (
                          <tr key={x.student.student_id}>
                            <td>
                              <Link className="learner-name" to={`/learners/${x.student.student_id}`}>
                                {x.student.first_name} {x.student.last_name}
                              </Link>
                            </td>
                            <td>{x.className}</td>
                            <td>{x.student.left_on ? fmtDay(x.student.left_on) : '–'}</td>
                            <td>{x.student.palm_enrolled ? <span className="badge neutral">Deactivated</span> : <span className="muted">None (QR card revoked)</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}
            <div className="note" style={{ marginTop: 16 }}>
              {e.palmGoLive
                ? `Palm capture went live on ${fmtLong(e.palmGoLive)}, after the 11 September biometric consent gate. Every check-in before that date is QR or authorised manual. `
                : 'The biometric consent gate was not passed, so the school runs in QR-only mode and no palm data exists. '}
              Palm templates never leave the enrolment device and never reach this dashboard, the warehouse or the reports. Only the learner's
              <code> student_id</code> is sent when a palm is matched.
            </div>
          </>
        )}
      </Loaded>
    </>
  )
}
