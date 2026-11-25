import { useNavigate } from 'react-router-dom'
import { ArrowLeft, EyeOff } from 'lucide-react'
import { weekOf } from '../../data/api'
import { liveLearner } from '../../data/live'
import type { FollowUp } from '../../data/rules'
import type { AttendanceStatus, ReasonCode } from '../../data/types'
import { useSession } from '../../state/session'
import { Card, Loaded, PageHead, StatusCell, StatusLegend, Swatch, Tile, useApi } from '../../components/ui'
import { DataTable } from '../../components/DataTable'
import { LiveSource } from '../../components/LiveBits'
import { fmtDay, fmtShort, METHOD_LABEL, pct, pp, REASON_LABEL, weekdayOf } from '../../lib/format'

const METHOD_COLOR: Record<string, string> = { PALM_VEIN: 'var(--s-palm)', AUTHORISED_MANUAL: 'var(--s-manual)', QR: 'var(--s-qr)' }
const methodLabel = (m: string) => (METHOD_LABEL as Record<string, string>)[m] ?? m
const WD = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export default function LiveLearner({ studentId }: { studentId: string }) {
  const { session, followUps, setFollowUp } = useSession()
  const navigate = useNavigate()
  const q = useApi(['live-learner', session.schoolId, studentId], () => liveLearner(session, studentId))

  return (
    <Loaded q={q}>
      {(l) => {
        const s = l.student
        const st = l.state
        const byDate = new Map(l.history.map((h) => [h.date, h]))
        const registered = new Set(l.classRegisterDays)
        const weeks = [...new Set(l.termDays.map(weekOf))]
        const absences = l.history.filter((h) => h.status === 'ABSENT').reverse()
        const methods = l.methods ? Object.entries(l.methods).sort((a, b) => b[1] - a[1]) : []
        const methodTotal = methods.reduce((a, [, k]) => a + k, 0)
        const wd = [1, 2, 3, 4, 5].map((d) => ({ day: WD[d], ...(st?.weekdayAbsence?.[d] ?? { marked: 0, absent: 0 }) }))
        const worstWd = Math.max(1, ...wd.map((w) => (w.marked ? w.absent / w.marked : 0)))
        const recentDelta = st?.rateRecent != null && st?.ratePrior != null ? st.rateRecent - st.ratePrior : null
        return (
          <>
            <button onClick={() => navigate(-1)} className="btn no-print" style={{ marginBottom: 14 }}>
              <ArrowLeft size={16} /> Back
            </button>
            <PageHead title={s.name} sub={`${l.cls.name} · Admission no. ${s.admissionNo || '–'} · ${l.period.term?.name ?? 'last 14 weeks'}`}>
              {st?.severity ? (
                <span className={`badge ${st.severity === 'HIGH' ? 'high' : 'watch'}`}>Flagged · {st.severity === 'HIGH' ? 'High priority' : 'Watch'}</span>
              ) : (
                <span className="badge ok">Not flagged</span>
              )}
            </PageHead>

            <div className="grid tiles">
              <Tile
                label="Term attendance"
                value={l.termRate === null ? '–' : l.termRate.toFixed(1)}
                unit={l.termRate === null ? undefined : '%'}
                alert={l.termRate !== null && l.termRate < l.rules.termRateBelow}
                sub={
                  l.termRate !== null && l.classRate !== null ? (
                    <>
                      Class average {pct(l.classRate)} (<span className={l.termRate - l.classRate >= 0 ? 'delta-up' : 'delta-down'}>{pp(l.termRate - l.classRate)}</span>)
                    </>
                  ) : undefined
                }
              />
              <Tile
                label="Days absent"
                value={l.absences}
                unit={` of ${l.history.length}`}
                sub={st?.streak ? `Absent the last ${st.streak} school day(s)` : st?.unmarkedDays ? `Not on the register for the last ${st.unmarkedDays} day(s)` : 'Attended the last school day'}
              />
              <Tile label="Days late" value={l.lates} sub="Arrived after register opened" />
              <Tile
                label="Last 20 days"
                value={st?.rateRecent == null ? '–' : st.rateRecent.toFixed(1)}
                unit={st?.rateRecent == null ? undefined : '%'}
                sub={recentDelta !== null ? <span className={recentDelta >= 0 ? 'delta-up' : 'delta-down'}>{pp(recentDelta)} on earlier this term</span> : 'Too early in the term to compare'}
              />
            </div>

            {st?.severity && (
              <Card title="Why this learner is flagged" sub="Rule-based: these are the thresholds that were crossed.">
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <div>
                    {st.reasons.map((r) => (
                      <span className="reason" key={r} style={{ fontSize: 14 }}>
                        {r}
                      </span>
                    ))}
                    {st.lastPresent && <p className="muted small" style={{ marginTop: 8 }}>Last attended {fmtDay(st.lastPresent)}.</p>}
                  </div>
                  <label className="field">
                    Follow-up
                    <select className="select" value={followUps[s.id] ?? 'NEW'} onChange={(e) => setFollowUp(s.id, e.target.value as FollowUp)}>
                      <option value="NEW">New</option>
                      <option value="CONTACTED">Guardian contacted</option>
                      <option value="RESOLVED">Resolved</option>
                    </select>
                  </label>
                </div>
              </Card>
            )}

            <div className="grid two" style={{ marginTop: 16 }}>
              <Card title="Term calendar" sub="One row per week. Blank: no register for the class that day.">
                <div className="cal" role="table" aria-label="Attendance by day">
                  <span />
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
                    <span className="hd" key={d}>
                      {d[0]}
                    </span>
                  ))}
                  {weeks.map((w) => (
                    <WeekRow key={w} week={w} byDate={byDate} termDays={l.termDays} registered={registered} />
                  ))}
                </div>
                <div style={{ marginTop: 12 }}>
                  <StatusLegend />
                </div>
              </Card>

              <div className="grid" style={{ alignContent: 'start' }}>
                <Card title="Absence by weekday" sub="Share of marked days missed, this term">
                  <div className="bars">
                    {wd.map((w) => {
                      const share = w.marked ? w.absent / w.marked : 0
                      return (
                        <div className="bar-row" key={w.day}>
                          <span>{w.day}</span>
                          <span className="bar-track" title={`${w.absent} of ${w.marked} ${w.day}s missed`}>
                            <span className="bar-fill" style={{ width: `${(share / worstWd) * 100}%`, background: 'var(--s-main)' }} />
                          </span>
                          <span className="v">
                            {w.absent}/{w.marked}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </Card>

                <Card title="Absences this term" sub={absences.length ? 'Most recent first, with the recorded reason' : undefined}>
                  {absences.length === 0 ? (
                    <p className="muted">No absences this term.</p>
                  ) : (
                    <DataTable
                      label="Absences this term"
                      rows={absences}
                      rowKey={(a) => a.date}
                      searchPlaceholder="Search dates or reasons"
                      pageSize={10}
                      defaultSort={{ id: 'date', dir: 'desc' }}
                      columns={[
                        { id: 'date', header: 'Date', value: (a) => a.date, cell: (a) => fmtDay(a.date) },
                        { id: 'reason', header: 'Reason', value: (a) => (a.reason ? (REASON_LABEL[a.reason as ReasonCode] ?? a.reason) : 'Not given'), filter: 'select' },
                      ]}
                    />
                  )}
                </Card>

                {l.minimised ? (
                  <div className="note" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <EyeOff size={16} aria-hidden /> Check-in method and device details are hidden for counsellors (data minimisation).
                  </div>
                ) : (
                  methodTotal > 0 && (
                    <Card title="How check-ins were captured" sub="Days attended this term, by method">
                      <div className="bar-track" style={{ height: 18 }} role="img" aria-label="Capture method split">
                        {methods.map(([m, k]) => (
                          <span key={m} className="bar-fill" style={{ width: `${(k / methodTotal) * 100}%`, background: METHOD_COLOR[m] ?? 'var(--s-context)', borderRadius: 0 }} />
                        ))}
                      </div>
                      <div className="legend" style={{ marginTop: 10 }}>
                        {methods.map(([m, k]) => (
                          <span key={m}>
                            <Swatch color={METHOD_COLOR[m] ?? 'var(--s-context)'} /> {methodLabel(m)} <b className="num">{k}</b>
                          </span>
                        ))}
                      </div>
                    </Card>
                  )
                )}
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <LiveSource h={l} />
            </div>
          </>
        )
      }}
    </Loaded>
  )
}

function WeekRow({
  week,
  byDate,
  termDays,
  registered,
}: {
  week: string
  byDate: Map<string, { status: AttendanceStatus }>
  termDays: string[]
  registered: Set<string>
}) {
  const days = termDays.filter((d) => weekOf(d) === week)
  return (
    <>
      <span className="wk">{fmtShort(week)}</span>
      {[1, 2, 3, 4, 5].map((wd) => {
        const d = days.find((x) => weekdayOf(x) === wd)
        if (!d) return <span key={wd} className="cell NONE" title="No school" />
        if (!registered.has(d)) return <span key={wd} className="cell NONE no-register" title={`${fmtDay(d)}: no register received`} />
        return <StatusCell key={wd} status={byDate.get(d)?.status ?? null} date={d} />
      })}
    </>
  )
}
