import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { getMeta, getTermReport } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { pct } from '../lib/format'
import { DemoNote } from '../components/LiveBits'
import { useLive } from '../data/live'
import LiveClasses from './live/LiveClasses'

export default function Classes() {
  const { session } = useSession()
  const live = useLive(session)
  return (
    <>
      <PageHead title="Classes" sub="Open a class to see its daily register and each learner's pattern." />
      {live === 'loading' ? <div className="card empty">Loading…</div> : live ? <LiveClasses /> : <DemoClasses />}
    </>
  )
}

function DemoClasses() {
  const { session, rules } = useSession()
  const meta = getMeta(session.schoolId)
  const q = useApi(['report', session, rules], () => getTermReport(session, rules))
  return (
    <>
      <DemoNote />
      <Loaded q={q}>
        {(r) => (
          <Card>
            <DataTable
              label="Classes"
              rows={r.classRows}
              rowKey={(c) => c.class_id}
              searchPlaceholder="Search classes or teachers"
              defaultSort={{ id: 'class', dir: 'asc' }}
              columns={[
                {
                  id: 'class',
                  header: 'Class',
                  value: (c) => c.name,
                  cell: (c) => (
                    <Link className="learner-name" to={`/classes/${c.class_id}`}>
                      {c.name}
                    </Link>
                  ),
                },
                {
                  id: 'teacher',
                  header: 'Class teacher',
                  filter: 'select',
                  value: (c) => meta.teachers.find((t) => t.teacher_id === meta.classes.find((x) => x.class_id === c.class_id)?.teacher_id)?.name ?? '',
                },
                { id: 'learners', header: 'Learners', align: 'right', value: (c) => c.learners, filter: 'range' },
                { id: 'rate', header: 'Attendance', align: 'right', value: (c) => c.rate, cell: (c) => pct(c.rate), filter: 'range' },
                { id: 'chronic', header: 'Chronically absent', align: 'right', value: (c) => c.chronic, filter: 'range' },
                { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged, filter: 'range', cell: (c) => (c.flagged > 0 ? <span className="badge watch">{c.flagged}</span> : '0') },
                {
                  id: 'open',
                  header: <span className="visually-hidden">Open</span>,
                  always: true,
                  noCsv: true,
                  align: 'right',
                  cell: (c) => (
                    <Link to={`/classes/${c.class_id}`} aria-label={`Open ${c.name}`}>
                      <ChevronRight size={18} />
                    </Link>
                  ),
                },
              ]}
            />
          </Card>
        )}
      </Loaded>
    </>
  )
}
