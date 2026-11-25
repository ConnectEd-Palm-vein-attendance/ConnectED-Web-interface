import { Download, Printer } from 'lucide-react'
import { getMeta, getTermReport } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, Tile, useApi } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { downloadCsv, fmtLong, pct } from '../lib/format'
import { DemoNote } from '../components/LiveBits'
import { useLive } from '../data/live'
import LiveReports from './live/LiveReports'

const KPI_DEFS: [string, string][] = [
  ['Attendance rate', '(Present + Late) ÷ learner-days marked, for the selected term.'],
  ['Learner-day', 'One learner on one school day with a register mark. Weekends, public holidays and half-term are excluded.'],
  ['Late', 'Checked in after the register opened (from 08:05), counted as attended.'],
  ['Chronically absent', 'Term attendance below 90%, i.e. missed at least one day in ten.'],
  ['Flagged', 'Met at least one absence rule on the last school day of the term (see Absence rules).'],
]

export default function Reports() {
  const { session } = useSession()
  const live = useLive(session)
  return (
    <>
      <PageHead title="Term reports" sub="Summary for sharing with the school board or sub-county office. Print it, or export the numbers.">
        <button className="btn" onClick={() => window.print()}>
          <Printer size={16} /> Print
        </button>
      </PageHead>
      {live === 'loading' ? <div className="card empty">Loading…</div> : live ? <LiveReports /> : <DemoReports />}
    </>
  )
}

function DemoReports() {
  const { session, rules } = useSession()
  const meta = getMeta(session.schoolId)
  const q = useApi(['report', session, rules], () => getTermReport(session, rules))

  return (
    <>
      <DemoNote />
      <Loaded q={q}>
        {(r) => {
          const tot = r.classRows.reduce(
            (a, c) => ({
              learners: a.learners + c.learners,
              days: a.days + c.learnerDays,
              att: a.att + c.present + c.late,
              absent: a.absent + c.absent,
              chronic: a.chronic + c.chronic,
              flagged: a.flagged + c.flagged,
            }),
            { learners: 0, days: 0, att: 0, absent: 0, chronic: 0, flagged: 0 },
          )
          return (
            <>
              <p className="ink-2" style={{ marginBottom: 14 }}>
                <b>{meta.school.name}</b> · {r.term.name} · {r.schoolDays} school days · generated {fmtLong(meta.asOf(session.termId))}
              </p>
              <div className="grid tiles">
                <Tile label="Learners" value={tot.learners} />
                <Tile label="Attendance rate" value={((tot.att / tot.days) * 100).toFixed(1)} unit="%" />
                <Tile label="Learner-days missed" value={tot.absent.toLocaleString()} sub={`of ${tot.days.toLocaleString()} marked`} />
                <Tile label="Chronically absent" value={tot.chronic} sub={`${pct((tot.chronic / tot.learners) * 100, 0)} of learners`} />
              </div>

              <Card
                title="By class"
                actions={
                  <div className="filters no-print" style={{ margin: 0 }}>
                    <button
                      className="btn"
                      onClick={() =>
                        downloadCsv(`class-summary-${r.term.term_id}.csv`, [
                          ['Class', 'Learners', 'Learner-days', 'Present', 'Late', 'Absent', 'Attendance %', 'Chronically absent', 'Flagged'],
                          ...r.classRows.map((c) => [c.name, c.learners, c.learnerDays, c.present, c.late, c.absent, c.rate.toFixed(1), c.chronic, c.flagged]),
                        ])
                      }
                    >
                      <Download size={16} /> Class CSV
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        downloadCsv(`learner-attendance-${r.term.term_id}.csv`, [
                          ['Admission no', 'First name', 'Last name', 'Class', 'Days marked', 'Present', 'Late', 'Absent', 'Attendance %'],
                          ...r.learnerRows.map((l) => [
                            l.student.admission_no,
                            l.student.first_name,
                            l.student.last_name,
                            l.className,
                            l.days,
                            l.present,
                            l.late,
                            l.absent,
                            l.rate.toFixed(1),
                          ]),
                        ])
                      }
                    >
                      <Download size={16} /> Learner CSV
                    </button>
                  </div>
                }
              >
                <DataTable
                  label="Class summary"
                  rows={r.classRows}
                  rowKey={(c) => c.class_id}
                  searchPlaceholder="Search classes"
                  pageSize={25}
                  columns={[
                    { id: 'class', header: 'Class', value: (c) => c.name },
                    { id: 'learners', header: 'Learners', align: 'right', value: (c) => c.learners, filter: 'range' },
                    { id: 'days', header: 'Learner-days', align: 'right', value: (c) => c.learnerDays, cell: (c) => c.learnerDays.toLocaleString() },
                    { id: 'present', header: 'Present', align: 'right', value: (c) => c.present, cell: (c) => c.present.toLocaleString(), narrowHide: true },
                    { id: 'late', header: 'Late', align: 'right', value: (c) => c.late, narrowHide: true },
                    { id: 'absent', header: 'Absent', align: 'right', value: (c) => c.absent, filter: 'range' },
                    { id: 'rate', header: 'Attendance', align: 'right', value: (c) => c.rate, cell: (c) => <b>{pct(c.rate)}</b>, filter: 'range' },
                    { id: 'chronic', header: 'Chronic', align: 'right', value: (c) => c.chronic },
                    { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged },
                  ]}
                  footerRow={
                    r.classRows.length > 1 ? (
                      <tr style={{ fontWeight: 700 }}>
                        <td>Whole school</td>
                        <td className="r">{tot.learners}</td>
                        <td className="r">{tot.days.toLocaleString()}</td>
                        <td className="r" colSpan={2}>
                          {tot.att.toLocaleString()} attended
                        </td>
                        <td className="r">{tot.absent.toLocaleString()}</td>
                        <td className="r">{pct((tot.att / tot.days) * 100)}</td>
                        <td className="r">{tot.chronic}</td>
                        <td className="r">{tot.flagged}</td>
                      </tr>
                    ) : undefined
                  }
                />
              </Card>

              <Card title="Definitions" className="stack" sub="Every number in this dashboard uses these definitions.">
                <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(140px, max-content) 1fr', gap: '8px 20px' }}>
                  {KPI_DEFS.map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt style={{ fontWeight: 700 }}>{k}</dt>
                      <dd style={{ margin: 0 }} className="ink-2">
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </>
          )
        }}
      </Loaded>
    </>
  )
}
