import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { liveOverview } from '../../data/live'
import { useSession } from '../../state/session'
import { Card, Loaded, useApi } from '../../components/ui'
import { DataTable } from '../../components/DataTable'
import { LiveSource } from '../../components/LiveBits'
import { pct, pp } from '../../lib/format'

const n = (v: number | null) => v ?? NaN

export default function LiveClasses() {
  const { session } = useSession()
  const q = useApi(['live-overview', session.schoolId, session.role], () => liveOverview(session))
  return (
    <Loaded q={q}>
      {(o) => (
        <>
          <Card>
            <DataTable
              label="Classes"
              rows={o.byClass}
              rowKey={(c) => c.classId}
              searchPlaceholder="Search classes"
              defaultSort={{ id: 'class', dir: 'asc' }}
              columns={[
                {
                  id: 'class',
                  header: 'Class',
                  value: (c) => c.name,
                  cell: (c) => (
                    <Link className="learner-name" to={`/classes/${encodeURIComponent(c.classId)}`}>
                      {c.name}
                    </Link>
                  ),
                },
                { id: 'learners', header: 'Learners', align: 'right', value: (c) => c.learners, filter: 'range' },
                { id: 'rate', header: 'Attendance', align: 'right', value: (c) => n(c.rate), cell: (c) => pct(n(c.rate)), filter: 'range' },
                {
                  id: 'week',
                  header: 'This week',
                  align: 'right',
                  value: (c) => n(c.recentRate),
                  cell: (c) =>
                    c.recentRate === null ? (
                      <span className="muted">No registers</span>
                    ) : (
                      <>
                        {pct(c.recentRate)}{' '}
                        {c.rate !== null && Math.abs(c.recentRate - c.rate) >= 3 && (
                          <span className={`small ${c.recentRate >= c.rate ? 'delta-up' : 'delta-down'}`}>{pp(c.recentRate - c.rate)}</span>
                        )}
                      </>
                    ),
                },
                { id: 'chronic', header: 'Chronically absent', align: 'right', value: (c) => c.chronic, filter: 'range' },
                { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged, filter: 'range', cell: (c) => (c.flagged > 0 ? <span className={`badge ${c.high ? 'high' : 'watch'}`}>{c.flagged}</span> : '0') },
                {
                  id: 'registers',
                  header: 'Registers in',
                  align: 'right',
                  value: (c) => n(c.recentCompleteness),
                  cell: (c) =>
                    c.recentCompleteness === null ? '–' : <span className={c.recentCompleteness < 0.8 ? 'delta-down' : undefined}>{pct(c.recentCompleteness * 100, 0)}</span>,
                },
                {
                  id: 'open',
                  header: <span className="visually-hidden">Open</span>,
                  always: true,
                  noCsv: true,
                  align: 'right',
                  cell: (c) => (
                    <Link to={`/classes/${encodeURIComponent(c.classId)}`} aria-label={`Open ${c.name}`}>
                      <ChevronRight size={18} />
                    </Link>
                  ),
                },
              ]}
            />
          </Card>
          <div style={{ marginTop: 12 }}>
            <LiveSource h={o} completeness={o.completeness} />
            <p className="muted small">“This week” is the last 5 school days; “Registers in” is the share of those days the class register arrived.</p>
          </div>
        </>
      )}
    </Loaded>
  )
}
