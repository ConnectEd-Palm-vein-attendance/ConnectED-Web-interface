// Implements: FR-08
import { Download, Printer } from 'lucide-react'
import { getMeta, getTermReport } from '../data/api'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, Tile, useApi } from '../components/ui'
import { downloadCsv, fmtLong, pct } from '../lib/format'

const meta = getMeta()

const KPI_DEFS: [string, string][] = [
  ['Attendance rate', '(Present + Late) ÷ learner-days marked, for the selected term.'],
  ['Learner-day', 'One learner on one school day with a register mark. Weekends, public holidays and half-term are excluded.'],
  ['Late', 'Checked in after the register opened (from 08:05), counted as attended.'],
  ['Chronically absent', 'Term attendance below 90%, i.e. missed at least one day in ten.'],
  ['Flagged', 'Met at least one absence rule on the last school day of the term (see Absence rules).'],
]

export default function Reports() {
  const { session, rules, schoolMeta } = useSession()
  const q = useApi(['report', session, rules], () => getTermReport(session, rules))

  return (
    <>
      <PageHead title="Term reports" sub="Summary for sharing with the school board or sub-county office. Print it, or export the numbers.">
        <button className="btn" onClick={() => window.print()}>
          <Printer size={16} /> Print
        </button>
      </PageHead>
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
                <span className="badge fallback" style={{ marginRight: 8 }}>Draft · KPIs not yet approved</span>
                <b>{schoolMeta.school.name}</b> · {r.term.name} · {r.schoolDays} school days · generated {fmtLong(meta.asOf(session.termId))}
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
                          ['Admission no', 'First name', 'Last name', 'Class', 'On roll', 'Days marked', 'Present', 'Late', 'Absent', 'Attendance %'],
                          ...r.learnerRows.map((l) => [
                            l.student.admission_no,
                            l.student.first_name,
                            l.student.last_name,
                            l.className,
                            l.onRoll ? 'Yes' : `Left ${l.student.left_on}`,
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
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th className="r">Learners</th>
                        <th className="r">Learner-days</th>
                        <th className="r">Present</th>
                        <th className="r">Late</th>
                        <th className="r">Absent</th>
                        <th className="r">Attendance</th>
                        <th className="r">Chronic</th>
                        <th className="r">Flagged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.classRows.map((c) => (
                        <tr key={c.class_id}>
                          <td>{c.name}</td>
                          <td className="r">{c.learners}</td>
                          <td className="r">{c.learnerDays.toLocaleString()}</td>
                          <td className="r">{c.present.toLocaleString()}</td>
                          <td className="r">{c.late}</td>
                          <td className="r">{c.absent}</td>
                          <td className="r">
                            <b>{pct(c.rate)}</b>
                          </td>
                          <td className="r">{c.chronic}</td>
                          <td className="r">{c.flagged}</td>
                        </tr>
                      ))}
                      {r.classRows.length > 1 && (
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
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card
                title="Definitions"
                className="stack"
                sub="Proposed definitions used throughout this prototype. Under CSG KPI governance, formulas, filters and thresholds need approval by the Attendance Tracker product owner before reporting."
              >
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
