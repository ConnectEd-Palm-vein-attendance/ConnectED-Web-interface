import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getClassRegister } from '../data/api'
import { useSession } from '../state/session'
import { DataTable } from '../components/DataTable'
import { axisProps, Card, ChartCard, Loaded, PageHead, StatusCell, StatusLegend, Swatch, Tip, useApi } from '../components/ui'
import { fmtShort, pct, pctTicks, weekdayOf as weekday } from '../lib/format'
import { DemoNote } from '../components/LiveBits'
import { useLive } from '../data/live'
import LiveClassRegister from './live/LiveClassRegister'

const RANGES = [
  { weeks: 2, label: '2 weeks' },
  { weeks: 4, label: '4 weeks' },
  { weeks: 99, label: 'Whole term' },
]

export default function ClassRegister() {
  const { classId = '' } = useParams()
  const { session } = useSession()
  const live = useLive(session)
  if (live === 'loading') return <div className="card empty">Loading…</div>
  return live ? <LiveClassRegister classId={classId} /> : <DemoClassRegister classId={classId} />
}

function DemoClassRegister({ classId }: { classId: string }) {
  const { session } = useSession()
  const [weeks, setWeeks] = useState(4)
  const q = useApi(['register', session, classId, weeks], () => getClassRegister(session, classId, weeks))

  return (
    <Loaded q={q}>
      {(r) => {
        const rates = r.weekly.flatMap((w) => [w.classRate, w.schoolRate]).filter((x): x is number => x !== null)
        const yAxis = pctTicks(Math.min(...rates) - 1)
        return (
          <>
            <PageHead title={`${r.cls.name} register`} sub={`${r.teacher.name} · ${r.rows.length} learners · term attendance ${pct(r.termRate)}`} />
            <DemoNote />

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
                </div>
              }
            >
              <DataTable
                label={`${r.cls.name} register`}
                rows={r.rows}
                rowKey={(row) => row.student.student_id}
                searchPlaceholder="Search learners"
                tableClassName="register"
                pageSize={25}
                defaultSort={{ id: 'name', dir: 'asc' }}
                columns={[
                  {
                    id: 'name',
                    header: 'Learner',
                    headClassName: 'name',
                    className: 'name',
                    value: (row) => `${row.student.last_name}, ${row.student.first_name}`,
                    cell: (row) => (
                      <Link className="learner-name" to={`/learners/${row.student.student_id}`}>
                        {row.student.last_name}, {row.student.first_name}
                      </Link>
                    ),
                  },
                  ...r.days.map((d) => ({
                    id: d,
                    name: d,
                    always: true,
                    headTitle: d,
                    headClassName: `day ${weekday(d) === 1 ? 'monday' : ''}`,
                    className: `c ${weekday(d) === 1 ? 'monday' : ''}`,
                    header: (
                      <>
                        {['', 'M', 'T', 'W', 'T', 'F'][weekday(d)]}
                        <br />
                        {d.slice(8)}
                      </>
                    ),
                    value: (row: (typeof r.rows)[number]) => row.cells[d] ?? '',
                    cell: (row: (typeof r.rows)[number]) => <StatusCell status={row.cells[d] ?? null} date={d} />,
                  })),
                  {
                    id: 'term',
                    header: 'Term',
                    align: 'right' as const,
                    filter: 'range' as const,
                    value: (row) => Math.round(row.termRate),
                    cell: (row) => <span style={{ color: row.termRate < 90 ? 'var(--absent-bd)' : undefined, fontWeight: row.termRate < 90 ? 700 : undefined }}>{pct(row.termRate, 0)}</span>,
                  },
                  { id: 'abs', header: 'Abs', name: 'Absences', align: 'right' as const, filter: 'range' as const, value: (row) => row.absences },
                  { id: 'late', header: 'Late', align: 'right' as const, hidden: true, value: (row) => row.lates },
                ]}
              />
              <div style={{ marginTop: 12 }}>
                <StatusLegend />
              </div>
            </Card>

            <div className="stack">
              <ChartCard
                title={r.compareSchool ? 'Weekly attendance: class vs school' : 'Weekly attendance'}
                sub="Week starting"
                legend={
                  <>
                    <span>
                      <Swatch color="var(--s-main)" /> {r.cls.name}
                    </span>
                    {r.compareSchool && (
                      <span>
                        <Swatch color="var(--s-context)" /> Whole school
                      </span>
                    )}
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
                                  ...(w.schoolRate !== null ? [{ label: 'Whole school', value: pct(w.schoolRate), color: 'var(--s-context)' }] : []),
                                ]}
                              />
                            )
                          }}
                        />
                        {r.compareSchool && <Line dataKey="schoolRate" stroke="var(--s-context)" strokeWidth={2} dot={false} />}
                        <Line dataKey="classRate" stroke="var(--s-main)" strokeWidth={2} dot={{ r: 3, fill: 'var(--s-main)', stroke: 'var(--surface)', strokeWidth: 2 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{
                  head: ['Week of', r.cls.name, ...(r.compareSchool ? ['Whole school'] : [])],
                  alignRight: r.compareSchool ? [1, 2] : [1],
                  rows: r.weekly.map((w) => [fmtShort(w.week), pct(w.classRate), ...(w.schoolRate !== null ? [pct(w.schoolRate)] : [])]),
                }}
              />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
