import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { liveRegister } from '../../data/live'
import { useSession } from '../../state/session'
import { DataTable } from '../../components/DataTable'
import { axisProps, Card, ChartCard, Loaded, PageHead, StatusCell, StatusLegend, Swatch, Tip, useApi } from '../../components/ui'
import { LiveSource } from '../../components/LiveBits'
import { fmtDay, fmtShort, pct, pctTicks, weekdayOf as weekday } from '../../lib/format'

const RANGES = [
  { weeks: 2, label: '2 weeks' },
  { weeks: 4, label: '4 weeks' },
  { weeks: 99, label: 'Whole term' },
]
const n = (v: number | null) => v ?? NaN

export default function LiveClassRegister({ classId }: { classId: string }) {
  const { session } = useSession()
  const [weeks, setWeeks] = useState(4)
  const q = useApi(['live-register', session.schoolId, classId, weeks], () => liveRegister(session, classId, weeks))

  return (
    <Loaded q={q}>
      {(r) => {
        type Row = (typeof r.rows)[number]
        const missing = new Set(r.missingDays)
        const rates = r.weekly.flatMap((w) => [w.classRate, w.schoolRate]).filter((x): x is number => x !== null)
        const yAxis = pctTicks((rates.length ? Math.min(...rates) : 90) - 1)
        const flagged = r.rows.filter((x) => x.severity).length
        return (
          <>
            <PageHead
              title={`${r.cls.name} register`}
              sub={`${r.rows.length} learners · term attendance ${pct(n(r.termRate))}${flagged ? ` · ${flagged} flagged` : ''}`}
            />
            {r.missingDays.length > 0 && (
              <div className="note" style={{ marginBottom: 16 }}>
                <b>No register received</b> on {r.missingDays.length === 1 ? fmtDay(r.missingDays[0]) : `${r.missingDays.length} school days in this range (${r.missingDays.map(fmtDay).join(', ')})`}. Those columns are
                hatched; nobody is counted absent for them.
              </div>
            )}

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
                rowKey={(row) => row.studentId}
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
                    value: (row: Row) => row.name,
                    cell: (row: Row) => (
                      <>
                        <Link className="learner-name" to={`/learners/${encodeURIComponent(row.studentId)}`}>
                          {row.name}
                        </Link>
                        {row.severity && <span className={`badge ${row.severity === 'HIGH' ? 'high' : 'watch'}`} style={{ marginLeft: 6 }} title={row.reasons.join('; ')}>{row.severity === 'HIGH' ? 'High' : 'Watch'}</span>}
                      </>
                    ),
                  },
                  ...r.days.map((d) => ({
                    id: d,
                    name: d,
                    always: true,
                    headTitle: missing.has(d) ? `${d}: no register received` : d,
                    headClassName: `day ${weekday(d) === 1 ? 'monday' : ''} ${missing.has(d) ? 'no-register' : ''}`,
                    className: `c ${weekday(d) === 1 ? 'monday' : ''} ${missing.has(d) ? 'no-register' : ''}`,
                    header: (
                      <>
                        {['', 'M', 'T', 'W', 'T', 'F'][weekday(d)]}
                        <br />
                        {d.slice(8)}
                      </>
                    ),
                    value: (row: Row) => row.cells[d] ?? '',
                    cell: (row: Row) => <StatusCell status={row.cells[d] ?? null} date={d} />,
                  })),
                  {
                    id: 'term',
                    header: 'Term',
                    align: 'right' as const,
                    filter: 'range' as const,
                    value: (row: Row) => (row.termRate === null ? NaN : Math.round(row.termRate)),
                    cell: (row: Row) => {
                      const low = row.termRate !== null && row.termRate < r.rules.termRateBelow
                      return <span style={{ color: low ? 'var(--absent-bd)' : undefined, fontWeight: low ? 700 : undefined }}>{pct(n(row.termRate), 0)}</span>
                    },
                  },
                  { id: 'abs', header: 'Abs', name: 'Absences', align: 'right' as const, filter: 'range' as const, value: (row: Row) => row.absences },
                  { id: 'late', header: 'Late', align: 'right' as const, hidden: true, value: (row: Row) => row.lates },
                  { id: 'adm', header: 'Adm no', hidden: true, value: (row: Row) => row.admissionNo },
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
                                  { label: r.cls.name, value: pct(n(w.classRate)), color: 'var(--s-main)' },
                                  ...(r.compareSchool ? [{ label: 'Whole school', value: pct(n(w.schoolRate)), color: 'var(--s-context)' }] : []),
                                  { label: 'Registers', value: `${w.registers} of ${w.schoolDays} days` },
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
                  head: ['Week of', r.cls.name, ...(r.compareSchool ? ['Whole school'] : []), 'Registers'],
                  alignRight: r.compareSchool ? [1, 2, 3] : [1, 2],
                  rows: r.weekly.map((w) => [fmtShort(w.week), pct(n(w.classRate)), ...(r.compareSchool ? [pct(n(w.schoolRate))] : []), `${w.registers}/${w.schoolDays}`]),
                }}
              />
              <LiveSource h={r} />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
