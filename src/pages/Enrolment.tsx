import { Link } from 'react-router-dom'
import { getEnrolment } from '../data/api'
import { can } from '../data/roles'
import { useSession } from '../state/session'
import { Card, Denied, Loaded, PageHead, Swatch, Tile, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { pct } from '../lib/format'

const SEGMENTS = [
  { key: 'palm', label: 'Palm enrolled', color: 'var(--s-palm)' },
  { key: 'grantedNotEnrolled', label: 'Consent given, not enrolled', color: 'var(--s-manual)' },
  { key: 'declined', label: 'Consent declined: QR card', color: 'var(--s-qr)' },
  { key: 'pending', label: 'Consent pending', color: 'var(--s-context)' },
] as const

export default function Enrolment() {
  const { session } = useSession()
  const q = useApi(['enrolment', session], () => getEnrolment(session))
  if (!can(session.role, 'enrolment')) return <Denied message="Enrolment and consent records are for school and system administrators only." />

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
              <Tile label="Palm enrolled" value={e.palm} unit={` of ${e.total}`} sub={pct((e.palm / e.total) * 100, 0) + ' of learners'} />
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
                <div style={{ marginTop: 16 }}>
                  <DataTable
                    label="Enrolment by class"
                    rows={e.byClass}
                    rowKey={(c) => c.class_id}
                    searchPlaceholder="Search classes"
                    columns={[
                      { id: 'class', header: 'Class', value: (c) => c.name, nowrap: true },
                      ...SEGMENTS.map((sg) => ({ id: sg.key, header: sg.label, align: 'right' as const, value: (c: (typeof e.byClass)[number]) => c[sg.key] })),
                    ]}
                  />
                </div>
              </Card>

              <Card title="Needs action" sub={`${e.action.length} learners`}>
                <DataTable
                  label="Learners needing action"
                  rows={e.action}
                  rowKey={(a) => a.student.student_id}
                  searchPlaceholder="Search learners"
                  pageSize={10}
                  columns={[
                    {
                      id: 'learner',
                      header: 'Learner',
                      value: (a) => `${a.student.first_name} ${a.student.last_name}`,
                      cell: (a) => (
                        <Link className="learner-name" to={`/learners/${a.student.student_id}`}>
                          {a.student.first_name} {a.student.last_name}
                        </Link>
                      ),
                    },
                    { id: 'class', header: 'Class', value: (a) => a.className, filter: 'select' },
                    { id: 'need', header: 'Needs', value: (a) => a.need, filter: 'select' },
                  ]}
                />
              </Card>
            </div>
            <div className="note" style={{ marginTop: 16 }}>
              Palm templates never leave the enrolment device and never reach this dashboard, the warehouse or the reports. Only the learner's
              <code> student_id</code> is sent when a palm is matched.
            </div>
          </>
        )}
      </Loaded>
    </>
  )
}
