// Implements: FR-08, NFR-03
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Search } from 'lucide-react'
import { getMeta, listFlags } from '../data/api'
import type { FollowUp } from '../data/rules'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, StatusLegend, Strip, Tile, useApi } from '../components/ui'
import { downloadCsv, fmtDay, fmtLong, pctDown } from '../lib/format'

const meta = getMeta()
const FOLLOW_LABEL: Record<FollowUp, string> = { NEW: 'New', CONTACTED: 'Guardian contacted', RESOLVED: 'Resolved' }

export default function EarlyWarning() {
  const { session, rules, followUps, setFollowUp, schoolMeta } = useSession()
  const q = useApi(['flags', session, rules], () => listFlags(session, rules))
  const [search, setSearch] = useState('')
  const [cls, setCls] = useState('ALL')
  const [sev, setSev] = useState<'ALL' | 'HIGH' | 'WATCH'>('ALL')
  const [fu, setFu] = useState<'ALL' | FollowUp>('ALL')

  const term = meta.terms.find((t) => t.term_id === session.termId)!
  const canEditRules = session.role === 'HEAD_TEACHER' || session.role === 'ADMIN'
  const showClassFilter = session.role !== 'CLASS_TEACHER'

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data ?? []).filter((f) => {
      const status = followUps[f.student.student_id] ?? 'NEW'
      if (cls !== 'ALL' && f.student.class_id !== cls) return false
      if (sev !== 'ALL' && f.severity !== sev) return false
      if (fu !== 'ALL' && status !== fu) return false
      if (s && !`${f.student.first_name} ${f.student.last_name} ${f.student.admission_no}`.toLowerCase().includes(s)) return false
      return true
    })
  }, [q.data, search, cls, sev, fu, followUps])

  return (
    <>
      <PageHead
        title="Early warning"
        sub={
          <>
            Learners the absence rules flagged in {term.name}, as of {fmtLong(meta.asOf(session.termId))}.
            {session.role === 'CLASS_TEACHER' && ' Showing your class only.'}
          </>
        }
      />
      <Loaded q={q}>
        {(flags) => {
          const high = flags.filter((f) => f.severity === 'HIGH').length
          const fresh = flags.filter((f) => (followUps[f.student.student_id] ?? 'NEW') === 'NEW').length
          const outNow = flags.filter((f) => f.trailingRun > 0).length
          return (
            <>
              <div className="grid tiles">
                <Tile label="Flagged learners" value={flags.length} alert={flags.length > 0} sub="Triggered at least one rule" />
                <Tile label="High priority" value={high} sub="Two or more rules, a current run of absences, or below 80%" />
                <Tile label="Not yet followed up" value={fresh} sub="Status still “New”" />
                <Tile label="Absent on the last school day" value={outNow} sub="Among flagged learners" />
              </div>

              <div className="note" style={{ marginBottom: 16 }}>
                <b>Rules in use:</b> {rules.windowAbsences}+ absences in the last {rules.windowDays} school days · {rules.consecutive}+ days absent in a row · term attendance below {rules.termRateBelow}%.{' '}
                {canEditRules && <Link to="/rules">Change rules</Link>}
              </div>

              <Card>
                <div className="filters">
                  <label className="field" style={{ flex: '1 1 220px' }}>
                    Search
                    <span style={{ position: 'relative' }}>
                      <Search size={16} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)' }} aria-hidden />
                      <input className="input" style={{ width: '100%', paddingLeft: 32 }} placeholder="Name or admission number" value={search} onChange={(e) => setSearch(e.target.value)} />
                    </span>
                  </label>
                  {showClassFilter && (
                    <label className="field">
                      Class
                      <select className="select" value={cls} onChange={(e) => setCls(e.target.value)}>
                        <option value="ALL">All classes</option>
                        {schoolMeta.classes.map((c) => (
                          <option key={c.class_id} value={c.class_id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="field">
                    Priority
                    <div className="seg" role="group" aria-label="Priority">
                      {(['ALL', 'HIGH', 'WATCH'] as const).map((v) => (
                        <button key={v} aria-pressed={sev === v} onClick={() => setSev(v)}>
                          {v === 'ALL' ? 'All' : v === 'HIGH' ? 'High' : 'Watch'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="field">
                    Follow-up
                    <select className="select" value={fu} onChange={(e) => setFu(e.target.value as typeof fu)}>
                      <option value="ALL">Any status</option>
                      {(Object.keys(FOLLOW_LABEL) as FollowUp[]).map((k) => (
                        <option key={k} value={k}>
                          {FOLLOW_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="btn"
                    onClick={() =>
                      downloadCsv(`early-warning-${session.termId}.csv`, [
                        ['Admission no', 'Name', 'Class', 'Priority', 'Reasons', 'Term attendance %', 'Last attended', 'Follow-up'],
                        ...filtered.map((f) => [
                          f.student.admission_no,
                          `${f.student.first_name} ${f.student.last_name}`,
                          f.className,
                          f.severity,
                          f.reasons.join('; '),
                          (Math.floor(f.termRate * 10) / 10).toFixed(1),
                          f.lastAttended ?? '',
                          FOLLOW_LABEL[followUps[f.student.student_id] ?? 'NEW'],
                        ]),
                      ])
                    }
                  >
                    <Download size={16} /> Export CSV
                  </button>
                </div>

                <div className="table-wrap">
                  <table className="flags-table">
                    <thead>
                      <tr>
                        <th>Learner</th>
                        <th>Priority</th>
                        <th>Why flagged</th>
                        <th>Last 20 school days</th>
                        <th className="r">Term</th>
                        <th>Last attended</th>
                        <th>Follow-up</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((f) => (
                        <tr key={f.student.student_id}>
                          <td>
                            <Link className="learner-name" to={`/learners/${f.student.student_id}`}>
                              {f.student.first_name} {f.student.last_name}
                            </Link>
                            <div className="muted small">
                              {f.className} · Adm {f.student.admission_no}
                            </div>
                          </td>
                          <td>
                            <span className={`badge ${f.severity === 'HIGH' ? 'high' : 'watch'}`}>{f.severity === 'HIGH' ? 'High' : 'Watch'}</span>
                          </td>
                          <td style={{ maxWidth: 300 }}>
                            {f.reasons.map((r) => (
                              <span className="reason" key={r}>
                                {r}
                              </span>
                            ))}
                          </td>
                          <td>
                            <Strip items={f.recent} />
                          </td>
                          <td className="r" data-label="Term attendance">{pctDown(f.termRate)}</td>
                          <td className="small" data-label="Last attended">{f.lastAttended ? fmtDay(f.lastAttended) : 'Not this term'}</td>
                          <td>
                            <select
                              className="select"
                              aria-label={`Follow-up for ${f.student.first_name}`}
                              value={followUps[f.student.student_id] ?? 'NEW'}
                              onChange={(e) => setFollowUp(f.student.student_id, e.target.value as FollowUp)}
                            >
                              {(Object.keys(FOLLOW_LABEL) as FollowUp[]).map((k) => (
                                <option key={k} value={k}>
                                  {FOLLOW_LABEL[k]}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filtered.length === 0 && <div className="empty">No flagged learners match these filters.</div>}
                </div>
                <p className="muted small" style={{ marginTop: 12 }} aria-live="polite">
                  Showing {filtered.length} of {flags.length} flagged learners
                </p>
                <div style={{ marginTop: 14 }}>
                  <StatusLegend />
                </div>
              </Card>
            </>
          )
        }}
      </Loaded>
    </>
  )
}
