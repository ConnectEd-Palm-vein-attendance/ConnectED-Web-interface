// Implements: FR-08
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getOverview, type DayPoint } from '../data/api'
import { useSession } from '../state/session'
import { axisProps, Card, ChartCard, Loaded, PageHead, Tile, Tip, useApi } from '../components/ui'
import { fmtDay, fmtLong, fmtShort, pct, pctTicks, pp, REASON_LABEL } from '../lib/format'
import type { ReasonCode } from '../data/types'

export default function Overview() {
  const { session, rules } = useSession()
  const q = useApi(['overview', session, rules], () => getOverview(session, rules))

  return (
    <>
      <PageHead
        title="School overview"
        sub={session.role === 'CLASS_TEACHER' ? 'Your class at a glance.' : 'Attendance across all classes, from the curated daily facts.'}
      />
      <Loaded q={q}>
        {(o) => {
          const delta = o.prevRate !== null ? o.termRate - o.prevRate : null
          const t = o.today
          const yAxis = pctTicks(Math.min(...o.daily.map((d) => d.rate)) - 1)
          const maxClassAbs = Math.max(...o.byClass.map((c) => 100 - c.rate))
          const reasonTotal = Object.values(o.reasons).reduce((a, b) => a + (b ?? 0), 0)
          return (
            <>
              <div className="grid tiles">
                <Tile
                  label={`Attendance rate · ${o.term.name}`}
                  value={o.termRate.toFixed(1)}
                  unit="%"
                  sub={
                    delta !== null ? (
                      <>
                        <span className={delta >= 0 ? 'delta-up' : 'delta-down'}>{pp(delta)}</span> vs {o.prevTermName}
                      </>
                    ) : (
                      'First term on record'
                    )
                  }
                />
                <Tile
                  label={`Last school day · ${fmtDay(o.asOf)}`}
                  value={t.present + t.late}
                  unit={` / ${t.present + t.late + t.absent}`}
                  sub={`${t.absent} absent · ${t.late} late`}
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
                <Tile
                  label="Chronically absent"
                  value={o.chronic}
                  unit={` of ${o.learners}`}
                  sub="Missed 10% or more of this term's school days"
                />
              </div>

              <div className="grid two-one">
                <ChartCard
                  title="Daily attendance rate"
                  sub={`Present + late ÷ marked learners, each school day of ${o.term.name}`}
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
                              const d = payload[0].payload as DayPoint
                              return (
                                <Tip
                                  title={fmtDay(d.date)}
                                  rows={[
                                    { label: 'Attendance', value: pct(d.rate), color: 'var(--s-main)' },
                                    { label: 'Present', value: String(d.present) },
                                    { label: 'Late', value: String(d.late) },
                                    { label: 'Absent', value: String(d.absent) },
                                  ]}
                                />
                              )
                            }}
                          />
                          <Line type="linear" dataKey="rate" stroke="var(--s-main)" strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  }
                  table={{
                    head: ['Date', 'Attendance', 'Present', 'Late', 'Absent'],
                    alignRight: [1, 2, 3, 4],
                    rows: [...o.daily].reverse().map((d) => [fmtDay(d.date), pct(d.rate), d.present, d.late, d.absent]),
                  }}
                />

                <Card title="Absence by class" sub={`Share of learner-days missed · ${o.term.name}`}>
                  <div className="bars">
                    {o.byClass.map((c) => {
                      const abs = 100 - c.rate
                      return (
                        <div className="bar-row" key={c.class_id}>
                          <span>
                            {session.role === 'CLASS_TEACHER' || session.role === 'HEAD_TEACHER' || session.role === 'ADMIN' ? (
                              <Link className="learner-name" to={`/classes/${c.class_id}`}>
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
                  <div className="table-wrap" style={{ marginTop: 16 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Class</th>
                          <th className="r">Term rate</th>
                          <th className="r">Last day</th>
                          <th className="r">Flagged</th>
                        </tr>
                      </thead>
                      <tbody>
                        {o.byClass.map((c) => (
                          <tr key={c.class_id}>
                            <td>{c.name}</td>
                            <td className="r">{pct(c.rate)}</td>
                            <td className="r">{pct(c.todayRate, 0)}</td>
                            <td className="r">{c.flagged}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
                  table={{ head: ['Weekday', 'Absent'], alignRight: [1], rows: o.weekdays.map((w) => [w.day, pct(w.absenceRate)]) }}
                />
                <Card title="Recorded absence reasons" sub="Reason code on absence records, this term">
                  <div className="bars">
                    {(Object.entries(o.reasons) as [ReasonCode, number][])
                      .sort((a, b) => b[1] - a[1])
                      .map(([code, n]) => (
                        <div className="bar-row" key={code}>
                          <span>{REASON_LABEL[code]}</span>
                          <span className="bar-track">
                            <span className="bar-fill" style={{ width: `${(n / reasonTotal) * 100}%`, background: code === 'UNKNOWN' ? 'var(--s-context)' : 'var(--s-main)' }} />
                          </span>
                          <span className="v">{pct((n / reasonTotal) * 100, 0)}</span>
                        </div>
                      ))}
                  </div>
                  <p className="muted small" style={{ marginTop: 14 }}>
                    {reasonTotal} absence records.{' '}
                    {(o.reasons.UNKNOWN ?? 0) / reasonTotal > 0.3 &&
                      `${pct(((o.reasons.UNKNOWN ?? 0) / reasonTotal) * 100, 0)} have no reason recorded; asking for one when the register closes would make this more useful.`}
                  </p>
                </Card>
              </div>
              <p className="muted small" style={{ marginTop: 16 }}>
                Attendance rate = (present + late) ÷ learner-days marked (proposed definition, pending product-owner approval). Data as of {fmtLong(o.asOf)}.
              </p>
            </>
          )
        }}
      </Loaded>
    </>
  )
}
