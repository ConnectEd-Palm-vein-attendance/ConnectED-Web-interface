// Implements: FR-08
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getClassRegister } from '../data/api'
import { useSession } from '../state/session'
import { axisProps, Card, ChartCard, Loaded, PageHead, StatusCell, StatusLegend, Swatch, Tip, useApi } from '../components/ui'
import { fmtShort, pct, pctDown, pctTicks, weekdayOf as weekday } from '../lib/format'

const RANGES = [
  { weeks: 2, label: '2 weeks' },
  { weeks: 4, label: '4 weeks' },
  { weeks: 99, label: 'Whole term' },
]

export default function ClassRegister() {
  const { classId = '' } = useParams()
  const { session } = useSession()
  const [weeks, setWeeks] = useState(4)
  const [sort, setSort] = useState<'name' | 'rate'>('name')
  const q = useApi(['register', session, classId, weeks], () => getClassRegister(session, classId, weeks))

  return (
    <Loaded q={q}>
      {(r) => {
        const rows = [...r.rows].sort((a, b) => (sort === 'rate' ? a.termRate - b.termRate : 0))
        const yAxis = pctTicks(Math.min(...r.weekly.flatMap((w) => [w.classRate, w.schoolRate])) - 1)
        return (
          <>
            <PageHead title={`${r.cls.name} register`} sub={`${r.teacher.name} · ${r.rows.length} learners · term attendance ${pct(r.termRate)}`} />

            <Card
              title="Daily register"
              sub="Each square is one school day. Columns start on Mondays."
              actions={
                <div className="filters no-print" style={{ margin: 0 }}>
                  <div className="seg" role="group" aria-label="Range">
                    {RANGES.map((x) => (
                      <button key={x.weeks} aria-pressed={weeks === x.weeks} onClick={() => setWeeks(x.weeks)}>
                        {x.label}
                      </button>
                    ))}
                  </div>
                  <div className="seg" role="group" aria-label="Sort">
                    <button aria-pressed={sort === 'name'} onClick={() => setSort('name')}>
                      A–Z
                    </button>
                    <button aria-pressed={sort === 'rate'} onClick={() => setSort('rate')}>
                      Lowest first
                    </button>
                  </div>
                </div>
              }
            >
              <div className="table-wrap">
                <table className="register">
                  <thead>
                    <tr>
                      <th className="name">Learner</th>
                      {r.days.map((d) => (
                        <th key={d} className={`day ${weekday(d) === 1 ? 'monday' : ''}`} title={d}>
                          {['', 'M', 'T', 'W', 'T', 'F'][weekday(d)]}
                          <br />
                          {d.slice(8)}
                        </th>
                      ))}
                      <th className="r">Term</th>
                      <th className="r">Abs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.student.student_id}>
                        <td className="name">
                          <Link className="learner-name" to={`/learners/${row.student.student_id}`}>
                            {row.student.last_name}, {row.student.first_name}
                          </Link>
                          {row.student.left_on && <div className="muted small">Left {fmtShort(row.student.left_on)}</div>}
                        </td>
                        {r.days.map((d) => (
                          <td key={d} className={`c ${weekday(d) === 1 ? 'monday' : ''}`}>
                            <StatusCell status={row.cells[d] ?? null} date={d} />
                          </td>
                        ))}
                        <td className="r" style={{ color: row.termRate < 90 ? 'var(--absent-bd)' : undefined, fontWeight: row.termRate < 90 ? 700 : undefined }}>
                          {pctDown(row.termRate)}
                        </td>
                        <td className="r">{row.absences}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 12 }}>
                <StatusLegend />
              </div>
            </Card>

            <div className="stack">
              <ChartCard
                title="Weekly attendance: class vs school"
                sub="Week starting"
                legend={
                  <>
                    <span>
                      <Swatch color="var(--s-main)" /> {r.cls.name}
                    </span>
                    <span>
                      <Swatch color="var(--s-context)" /> Whole school
                    </span>
                  </>
                }
                chart={
                  <div className="chart">
                    <ResponsiveContainer>
                      <LineChart data={r.weekly} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="week" {...axisProps} tickFormatter={fmtShort} />
                        <YAxis {...axisProps} axisLine={false} domain={yAxis.domain} ticks={yAxis.ticks} tickFormatter={(v) => `${v}%`} />
                        <Tooltip
                          cursor={{ stroke: 'var(--axis)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null
                            const w = payload[0].payload as (typeof r.weekly)[number]
                            return (
                              <Tip
                                title={`Week of ${fmtShort(w.week)}`}
                                rows={[
                                  { label: r.cls.name, value: pct(w.classRate), color: 'var(--s-main)' },
                                  { label: 'Whole school', value: pct(w.schoolRate), color: 'var(--s-context)' },
                                ]}
                              />
                            )
                          }}
                        />
                        <Line dataKey="schoolRate" stroke="var(--s-context)" strokeWidth={2} dot={false} />
                        <Line dataKey="classRate" stroke="var(--s-main)" strokeWidth={2} dot={{ r: 3, fill: 'var(--s-main)', stroke: 'var(--surface)', strokeWidth: 2 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{
                  head: ['Week of', r.cls.name, 'Whole school'],
                  alignRight: [1, 2],
                  rows: r.weekly.map((w) => [fmtShort(w.week), pct(w.classRate), pct(w.schoolRate)]),
                }}
              />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
