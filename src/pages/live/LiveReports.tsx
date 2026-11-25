import { Download } from 'lucide-react'
import { liveReport } from '../../data/live'
import { useSession } from '../../state/session'
import { Card, Loaded, Tile, useApi } from '../../components/ui'
import { DataTable } from '../../components/DataTable'
import { LiveSource } from '../../components/LiveBits'
import { downloadCsv, fmtLong, pct } from '../../lib/format'

const n = (v: number | null) => v ?? NaN
const fixed = (v: number | null) => (v === null ? '' : v.toFixed(1))
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')

export default function LiveReports() {
  const { session } = useSession()
  const q = useApi(['live-report', session.schoolId, session.role], () => liveReport(session))
  return (
    <Loaded q={q}>
      {(r) => {
        const termName = r.period.term?.name ?? 'Last 14 weeks'
        const tot = r.classRows.reduce(
          (a, c) => ({ learners: a.learners + c.learners, days: a.days + c.learnerDays, att: a.att + c.present + c.late, absent: a.absent + c.absent, chronic: a.chronic + c.chronic, flagged: a.flagged + c.flagged }),
          { learners: 0, days: 0, att: 0, absent: 0, chronic: 0, flagged: 0 },
        )
        const file = slug(termName)
        return (
          <>
            <p className="ink-2" style={{ marginBottom: 14 }}>
              <b>{r.school.name}</b> · {termName} · {r.schoolDays} school days so far
              {r.remainingSchoolDays > 0 && `, ${r.remainingSchoolDays} to go`} · registers up to {fmtLong(r.asOf)}
            </p>
            <div className="grid tiles">
              <Tile label="Learners" value={tot.learners} />
              <Tile label="Attendance rate" value={tot.days ? ((tot.att / tot.days) * 100).toFixed(1) : '–'} unit={tot.days ? '%' : undefined} />
              <Tile label="Learner-days missed" value={tot.absent.toLocaleString()} sub={`of ${tot.days.toLocaleString()} marked`} />
              <Tile label="Chronically absent" value={tot.chronic} sub={tot.learners ? `${pct((tot.chronic / tot.learners) * 100, 0)} of learners` : undefined} />
            </div>

            <Card
              title="By class"
              actions={
                <div className="filters no-print" style={{ margin: 0 }}>
                  <button
                    className="btn"
                    onClick={() =>
                      downloadCsv(`class-summary-${file}.csv`, [
                        ['Class', 'Learners', 'Learner-days', 'Present', 'Late', 'Absent', 'Attendance %', 'Chronically absent', 'Flagged', 'Registers received %'],
                        ...r.classRows.map((c) => [c.name, c.learners, c.learnerDays, c.present, c.late, c.absent, fixed(c.rate), c.chronic, c.flagged, c.completeness === null ? '' : (c.completeness * 100).toFixed(0)]),
                      ])
                    }
                  >
                    <Download size={16} /> Class CSV
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      downloadCsv(`learner-attendance-${file}.csv`, [
                        ['Admission no', 'Name', 'Class', 'Days marked', 'Present', 'Late', 'Absent', 'Attendance %', 'Flag'],
                        ...r.learnerRows.map((l) => [l.admissionNo, l.name, l.className, l.days, l.present, l.late, l.absent, fixed(l.rate), l.severity ?? '']),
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
                rowKey={(c) => c.classId}
                searchPlaceholder="Search classes"
                pageSize={25}
                columns={[
                  { id: 'class', header: 'Class', value: (c) => c.name },
                  { id: 'learners', header: 'Learners', align: 'right', value: (c) => c.learners, filter: 'range' },
                  { id: 'days', header: 'Learner-days', align: 'right', value: (c) => c.learnerDays, cell: (c) => c.learnerDays.toLocaleString() },
                  { id: 'present', header: 'Present', align: 'right', value: (c) => c.present, cell: (c) => c.present.toLocaleString(), narrowHide: true },
                  { id: 'late', header: 'Late', align: 'right', value: (c) => c.late, narrowHide: true },
                  { id: 'absent', header: 'Absent', align: 'right', value: (c) => c.absent, filter: 'range' },
                  { id: 'rate', header: 'Attendance', align: 'right', value: (c) => n(c.rate), cell: (c) => <b>{pct(n(c.rate))}</b>, filter: 'range' },
                  { id: 'chronic', header: 'Chronic', align: 'right', value: (c) => c.chronic },
                  { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged },
                  { id: 'registers', header: 'Registers', align: 'right', value: (c) => n(c.completeness), cell: (c) => (c.completeness === null ? '–' : pct(c.completeness * 100, 0)) },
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
                      <td className="r">{tot.days ? pct((tot.att / tot.days) * 100) : '–'}</td>
                      <td className="r">{tot.chronic}</td>
                      <td className="r">{tot.flagged}</td>
                      <td className="r">{pct(r.completeness * 100, 0)}</td>
                    </tr>
                  ) : undefined
                }
              />
            </Card>

            <Card title="Definitions" className="stack" sub="Every number on this page uses these definitions.">
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(140px, max-content) 1fr', gap: '8px 20px' }}>
                {[
                  ['Attendance rate', '(Present + Late) ÷ learner-days marked, this term so far.'],
                  ['Learner-day', 'One learner on one school day with a register mark. Days outside the term, holidays and closures from the school calendar are excluded.'],
                  ['Late', 'Checked in after the register opened; counted as attended.'],
                  ['Chronically absent', `Term attendance below ${r.rules.termRateBelow}% (the school's absence rule), with at least 10 days marked.`],
                  ['Flagged', 'Meets at least one of the school’s absence rules on the latest school day.'],
                  ['Registers', 'Share of school days on which the class register arrived. A missing register is left out of the rate, not counted as absence.'],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt style={{ fontWeight: 700 }}>{k}</dt>
                    <dd style={{ margin: 0 }} className="ink-2">
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
            <div style={{ marginTop: 12 }}>
              <LiveSource h={r} completeness={r.completeness} />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
