import { Link } from 'react-router-dom'
import { getMeta, listFlags } from '../data/api'
import type { FollowUp } from '../data/rules'
import { can } from '../data/roles'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, StatusLegend, Strip, Tile, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { fmtDay, fmtLong, pct } from '../lib/format'
import { DemoNote } from '../components/LiveBits'
import { useLive } from '../data/live'
import LiveEarlyWarning from './live/LiveEarlyWarning'

const FOLLOW_LABEL: Record<FollowUp, string> = { NEW: 'New', CONTACTED: 'Guardian contacted', RESOLVED: 'Resolved' }

export default function EarlyWarning() {
  const { session } = useSession()
  const live = useLive(session)
  if (live === 'loading') return <div className="card empty">Loading…</div>
  if (!live) return <DemoEarlyWarning />
  return (
    <>
      <PageHead
        title="Early warning"
        sub={<>Learners the absence rules flag, from synced registers.{session.role === 'CLASS_TEACHER' && ' Showing your class only.'}</>}
      />
      <LiveEarlyWarning />
    </>
  )
}

function DemoEarlyWarning() {
  const { session, rules, followUps, setFollowUp } = useSession()
  const meta = getMeta(session.schoolId)
  const q = useApi(['flags', session, rules], () => listFlags(session, rules))

  const term = meta.terms.find((t) => t.term_id === session.termId)!
  const canEditRules = can(session.role, 'rules')
  const showClassFilter = session.role !== 'CLASS_TEACHER'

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
      <DemoNote />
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
                <DataTable
                  label="Flagged learners"
                  rows={flags.map((f) => ({ ...f, status: followUps[f.student.student_id] ?? ('NEW' as FollowUp) }))}
                  rowKey={(f) => f.student.student_id}
                  searchPlaceholder="Search name or admission number"
                  tableClassName="flags-table"
                  pageSize={10}
                  defaultSort={{ id: 'priority', dir: 'asc' }}
                  csv={(rows) => [
                    ['Admission no', 'Name', 'Class', 'Priority', 'Reasons', 'Term attendance %', 'Last attended', 'Follow-up'],
                    ...rows.map((f) => [f.student.admission_no, `${f.student.first_name} ${f.student.last_name}`, f.className, f.severity, f.reasons.join('; '), f.termRate.toFixed(1), f.lastAttended ?? '', FOLLOW_LABEL[f.status]]),
                  ]}
                  searchText={(f) => f.reasons.join(' ')}
                  columns={[
                    {
                      id: 'learner',
                      header: 'Learner',
                      value: (f) => `${f.student.first_name} ${f.student.last_name} ${f.student.admission_no}`,
                      cell: (f) => (
                        <>
                          <Link className="learner-name" to={`/learners/${f.student.student_id}`}>
                            {f.student.first_name} {f.student.last_name}
                          </Link>
                          <div className="muted small">
                            {f.className} · Adm {f.student.admission_no}
                          </div>
                        </>
                      ),
                    },
                    { id: 'class', header: 'Class', hidden: true, filter: showClassFilter ? 'select' : undefined, value: (f) => f.className },
                    {
                      id: 'priority',
                      header: 'Priority',
                      filter: 'select',
                      value: (f) => (f.severity === 'HIGH' ? 'High' : 'Watch'),
                      cell: (f) => <span className={`badge ${f.severity === 'HIGH' ? 'high' : 'watch'}`}>{f.severity === 'HIGH' ? 'High' : 'Watch'}</span>,
                    },
                    {
                      id: 'why',
                      header: 'Why flagged',
                      value: (f) => f.reasons.join('; '),
                      className: 'why-cell',
                      cell: (f) => (
                        <>
                          {f.reasons.map((r) => (
                            <span className="reason" key={r}>
                              {r}
                            </span>
                          ))}
                        </>
                      ),
                    },
                    { id: 'recent', header: 'Last 20 school days', sortable: false, noCsv: true, cell: (f) => <Strip items={f.recent} /> },
                    { id: 'term', header: 'Term', align: 'right', label: 'Term attendance', value: (f) => f.termRate, cell: (f) => pct(f.termRate, 0), filter: 'range' },
                    {
                      id: 'last',
                      header: 'Last attended',
                      label: 'Last attended',
                      value: (f) => f.lastAttended ?? '',
                      cell: (f) => <span className="small">{f.lastAttended ? fmtDay(f.lastAttended) : 'Not this term'}</span>,
                    },
                    {
                      id: 'followup',
                      header: 'Follow-up',
                      filter: 'select',
                      value: (f) => FOLLOW_LABEL[f.status],
                      cell: (f) => (
                        <select className="select" aria-label={`Follow-up for ${f.student.first_name}`} value={f.status} onChange={(e) => setFollowUp(f.student.student_id, e.target.value as FollowUp)}>
                          {(Object.keys(FOLLOW_LABEL) as FollowUp[]).map((k) => (
                            <option key={k} value={k}>
                              {FOLLOW_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      ),
                    },
                  ]}
                />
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
