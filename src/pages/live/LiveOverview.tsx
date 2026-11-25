import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { liveOverview, type LiveDay } from '../../data/live'
import { can } from '../../data/roles'
import { useSession } from '../../state/session'
import { axisProps, Card, ChartCard, Loaded, Tile, Tip, useApi } from '../../components/ui'
import { DataTable } from '../../components/DataTable'
import { LiveSource, Partial } from '../../components/LiveBits'
import { fmtDay, fmtShort, pct, pctTicks, pp, REASON_LABEL } from '../../lib/format'
import type { ReasonCode } from '../../data/types'

const n = (v: number | null) => v ?? NaN

export default function LiveOverview() {
  const { session } = useSession()
  const q = useApi(['live-overview', session.schoolId, session.role], () => liveOverview(session))

  return (
    <Loaded q={q}>
      {(o) => {
        const termName = o.period.term?.name ?? 'the last 14 weeks'
        const delta = o.recentRate !== null && o.priorRate !== null ? o.recentRate - o.priorRate : null
        const t = o.lastDay
        const rates = o.daily.map((d) => d.rate).filter((r): r is number => r !== null)
        const yAxis = pctTicks((rates.length ? Math.min(...rates) : 90) - 1)
        const withRate = o.byClass.filter((c) => c.rate !== null)
        const maxClassAbs = Math.max(1, ...withRate.map((c) => 100 - c.rate!))
        const reasonTotal = Object.values(o.reasons).reduce((a, b) => a + (b ?? 0), 0)
        const missingDays = o.daily.filter((d) => d.registers < d.expected).length
        return (
          <>
            <div className="grid tiles">
              <Tile
                label={`Attendance rate · ${termName}`}
                value={o.termRate === null ? '–' : o.termRate.toFixed(1)}
                unit={o.termRate === null ? undefined : '%'}
                sub={
                  delta !== null ? (
                    <>
                      This week {pct(n(o.recentRate))}, <span className={delta >= 0 ? 'delta-up' : 'delta-down'}>{pp(delta)}</span> on the 4 weeks before
                    </>
                  ) : (
                    'Not enough weeks yet to compare'
                  )
                }
              />
              <Tile
                label={`Last school day · ${fmtDay(t.date)}`}
                value={t.present + t.late}
                unit={` / ${t.marked}`}
                alert={t.registers < t.expected}
                sub={
                  t.registers < t.expected
                    ? `${t.registers} of ${t.expected} class registers in · ${t.absent} absent`
                    : `${t.absent} absent · ${t.late} late`
                }
              />
              <Tile
                label="Flagged learners"
                value={o.flagged}
                alert={o.highFlags > 0}
                sub={
                  <>
                    {o.highFlags} high priority · <Link to="/early-warning">open list</Link>
                  </>
                }
              />
              <Tile label="Chronically absent" value={o.chronic} unit={` of ${o.learners}`} sub={`Below ${o.rules.termRateBelow}% of school days marked this term`} />
            </div>

            <div className="grid two-one">
              <ChartCard
                title="Daily attendance rate"
                sub={`Present + late ÷ marked learners, each school day of ${termName}${missingDays ? ` · ${missingDays} day(s) with registers missing` : ''}`}
                chart={
                  <div className="chart tall">
                    <ResponsiveContainer>
                      <LineChart data={o.daily} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="date" {...axisProps} tickFormatter={fmtShort} minTickGap={28} />
                        <YAxis {...axisProps} domain={yAxis.domain} ticks={yAxis.ticks} tickFormatter={(v) => `${v}%`} axisLine={false} />
                        <Tooltip
                          cursor={{ stroke: 'var(--axis)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null
                            const d = payload[0].payload as LiveDay
                            return (
                              <Tip
                                title={fmtDay(d.date)}
                                rows={[
                                  { label: 'Attendance', value: pct(n(d.rate)), color: 'var(--s-main)' },
                                  { label: 'Present', value: String(d.present) },
                                  { label: 'Late', value: String(d.late) },
                                  { label: 'Absent', value: String(d.absent) },
                                  { label: 'Registers', value: `${d.registers} of ${d.expected}` },
                                ]}
                              />
                            )
                          }}
                        />
                        <Line type="linear" dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={false} connectNulls={false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{
                  head: ['Date', 'Attendance', 'Present', 'Late', 'Absent', 'Registers'],
                  alignRight: [1, 2, 3, 4, 5],
                  rows: [...o.daily].reverse().map((d) => [fmtDay(d.date), pct(n(d.rate)), d.present, d.late, d.absent, `${d.registers}/${d.expected}`]),
                }}
              />

              <Card title="Absence by class" sub={`Share of learner-days missed · ${termName}`}>
                <div className="bars">
                  {withRate.map((c) => {
                    const abs = 100 - c.rate!
                    return (
                      <div className="bar-row" key={c.classId}>
                        <span>
                          {can(session.role, 'classes') ? (
                            <Link className="learner-name" to={`/classes/${encodeURIComponent(c.classId)}`}>
                              {c.name}
                            </Link>
                          ) : (
                            c.name
                          )}
                        </span>
                        <span className="bar-track" title={`${c.name}: ${pct(abs)} absent`}>
                          <span className="bar-fill" style={{ width: `${(abs / maxClassAbs) * 100}%`, background: 'var(--s-main)' }} />
                        </span>
                        <span className="v">{pct(abs)}</span>
                      </div>
                    )
                  })}
                </div>
                <div style={{ marginTop: 16 }}>
                  <DataTable
                    label="Classes this term"
                    rows={o.byClass}
                    rowKey={(c) => c.classId}
                    searchPlaceholder="Search classes"
                    columns={[
                      { id: 'class', header: 'Class', value: (c) => c.name },
                      { id: 'rate', header: 'Term rate', align: 'right', value: (c) => n(c.rate), cell: (c) => pct(n(c.rate)), filter: 'range' },
                      { id: 'today', header: 'Last day', align: 'right', value: (c) => n(c.lastDayRate), cell: (c) => (c.lastDayRate === null ? <span className="muted">No register</span> : pct(c.lastDayRate, 0)) },
                      { id: 'flagged', header: 'Flagged', align: 'right', value: (c) => c.flagged, filter: 'range' },
                      { id: 'registers', header: 'Registers', align: 'right', hidden: true, value: (c) => n(c.completeness), cell: (c) => (c.completeness === null ? '–' : pct(c.completeness * 100, 0)) },
                    ]}
                  />
                </div>
              </Card>
            </div>

            <div className="grid two" style={{ marginTop: 16 }}>
              <ChartCard
                title="Absence by weekday"
                sub="Share of learner-days missed, this term"
                chart={
                  <div className="chart">
                    <ResponsiveContainer>
                      <BarChart data={o.weekdays} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} barCategoryGap="30%">
                        <CartesianGrid vertical={false} stroke="var(--grid)" />
                        <XAxis dataKey="day" {...axisProps} />
                        <YAxis {...axisProps} axisLine={false} tickFormatter={(v) => `${v}%`} />
                        <Tooltip
                          cursor={{ fill: 'var(--surface-2)' }}
                          content={({ active, payload }) =>
                            active && payload?.length ? (
                              <Tip title={String(payload[0].payload.day)} rows={[{ label: 'Absent', value: pct(Number(payload[0].value)), color: 'var(--s-main)' }]} />
                            ) : null
                          }
                        />
                        <Bar dataKey="absenceRate" fill="var(--s-main)" radius={[4, 4, 0, 0]} maxBarSize={56} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                }
                table={{ head: ['Weekday', 'Absent'], alignRight: [1], rows: o.weekdays.map((w) => [w.day, pct(n(w.absenceRate))]) }}
              />
              <Card title="Recorded absence reasons" sub="Reason code on absence records, this term">
                {reasonTotal === 0 ? (
                  <p className="muted">No absences recorded yet.</p>
                ) : (
                  <>
                    <div className="bars">
                      {(Object.entries(o.reasons) as [ReasonCode, number][])
                        .sort((a, b) => b[1] - a[1])
                        .map(([code, k]) => (
                          <div className="bar-row" key={code}>
                            <span>{REASON_LABEL[code] ?? code}</span>
                            <span className="bar-track">
                              <span className="bar-fill" style={{ width: `${(k / reasonTotal) * 100}%`, background: code === 'UNKNOWN' ? 'var(--s-context)' : 'var(--s-main)' }} />
                            </span>
                            <span className="v">{pct((k / reasonTotal) * 100, 0)}</span>
                          </div>
                        ))}
                    </div>
                    <p className="muted small" style={{ marginTop: 14 }}>
                      {reasonTotal} absence records.{' '}
                      {(o.reasons.UNKNOWN ?? 0) / reasonTotal > 0.3 &&
                        `${pct(((o.reasons.UNKNOWN ?? 0) / reasonTotal) * 100, 0)} have no reason recorded; asking for one when the register closes would make this more useful.`}
                    </p>
                  </>
                )}
              </Card>
            </div>
            <div style={{ marginTop: 16, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <LiveSource h={o} completeness={o.completeness} />
              <Partial share={o.recentCompleteness} />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
