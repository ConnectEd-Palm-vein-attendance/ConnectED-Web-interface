// Implements: FR-08, NFR-04
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, EyeOff } from 'lucide-react'
import { getLearner, weekOf } from '../data/api'
import type { FollowUp } from '../data/rules'
import type { AttendanceStatus, CaptureMethod } from '../data/types'
import { useSession } from '../state/session'
import { Card, Loaded, PageHead, StatusCell, StatusLegend, Swatch, Tile, useApi } from '../components/ui'
import { fmtDay, fmtShort, METHOD_LABEL, pct, pp, REASON_LABEL, weekdayOf } from '../lib/format'

const METHOD_COLOR: Record<CaptureMethod, string> = {
  PALM_VEIN: 'var(--s-palm)',
  AUTHORISED_MANUAL: 'var(--s-manual)',
  QR: 'var(--s-qr)',
}

/** What the register says about the term's last school day, in words. */
function lastDayText(d: { date: string; marked: boolean; absentRun: number }, leftOn: string | null) {
  if (!d.marked) return leftOn && leftOn <= d.date ? `Left the school on ${fmtDay(leftOn)}` : 'Not marked on the last school day'
  if (d.absentRun === 0) return 'Attended the last school day'
  return d.absentRun === 1 ? 'Absent on the last school day' : `Absent the last ${d.absentRun} school days`
}

export default function Learner() {
  const { studentId = '' } = useParams()
  const { session, rules, followUps, setFollowUp } = useSession()
  const navigate = useNavigate()
  const q = useApi(['learner', session, studentId, rules], () => getLearner(session, studentId, rules))

  return (
    <Loaded q={q}>
      {(l) => {
        const s = l.student
        const byDate = new Map(l.history.map((h) => [h.date, h]))
        const weeks = [...new Set(l.termDays.map(weekOf))]
        const absences = l.history.filter((h) => h.status === 'ABSENT').reverse()
        const methodTotal = l.methods ? Object.values(l.methods).reduce((a, b) => a + (b ?? 0), 0) : 0
        const prev = l.otherTerms.find((t) => Number.isFinite(t.rate))
        return (
          <>
            <button onClick={() => navigate(-1)} className="btn no-print" style={{ marginBottom: 14 }}>
              <ArrowLeft size={16} /> Back
            </button>
            <PageHead
              title={`${s.first_name} ${s.last_name}`}
              sub={`${l.cls.name} · Admission no. ${s.admission_no} · ${l.term.name}`}
            >
              {l.leftOn && <span className="badge neutral">Left school {fmtShort(l.leftOn)} · template deactivated</span>}
              {l.flag ? (
                <span className={`badge ${l.flag.severity === 'HIGH' ? 'high' : 'watch'}`}>Flagged · {l.flag.severity === 'HIGH' ? 'High priority' : 'Watch'}</span>
              ) : (
                <span className="badge ok">Not flagged</span>
              )}
            </PageHead>

            <div className="grid tiles">
              <Tile
                label="Term attendance"
                value={(Math.floor(l.termRate * 10) / 10).toFixed(1)}
                unit="%"
                alert={l.termRate < rules.termRateBelow}
                sub={
                  <>
                    Class average {pct(l.classRate)} (<span className={l.termRate - l.classRate >= 0 ? 'delta-up' : 'delta-down'}>{pp(l.termRate - l.classRate)}</span>)
                  </>
                }
              />
              <Tile label="Days absent" value={l.absences} unit={` of ${l.history.length}`} sub={lastDayText(l.lastSchoolDay, l.leftOn)} />
              <Tile label="Days late" value={l.lates} sub="Arrived after register opened" />
              <Tile label={prev ? `${prev.name} attendance` : 'Earlier terms'} value={prev ? prev.rate.toFixed(1) : '–'} unit={prev ? '%' : undefined} sub="For comparison" />
            </div>

            {l.flag && (
              <Card title="Why this learner is flagged" className="" sub="Rule-based: these are the thresholds that were crossed.">
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <div>
                    {l.flag.reasons.map((r) => (
                      <span className="reason" key={r} style={{ fontSize: 14 }}>
                        {r}
                      </span>
                    ))}
                  </div>
                  <label className="field">
                    Follow-up
                    <select
                      className="select"
                      value={followUps[s.student_id] ?? 'NEW'}
                      onChange={(e) => setFollowUp(s.student_id, e.target.value as FollowUp)}
                    >
                      <option value="NEW">New</option>
                      <option value="CONTACTED">Guardian contacted</option>
                      <option value="RESOLVED">Resolved</option>
                    </select>
                  </label>
                </div>
              </Card>
            )}

            <div className="grid two" style={{ marginTop: 16 }}>
              <Card title="Term calendar" sub="One row per week">
                <div className="cal" role="table" aria-label="Attendance by day">
                  <span />
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
                    <span className="hd" key={d}>
                      {d[0]}
                    </span>
                  ))}
                  {weeks.map((w) => (
                    <WeekRow key={w} week={w} byDate={byDate} termDays={l.termDays} />
                  ))}
                </div>
                <div style={{ marginTop: 12 }}>
                  <StatusLegend />
                </div>
              </Card>

              <div className="grid" style={{ alignContent: 'start' }}>
                <Card
                  title="Absences this term"
                  sub={absences.length ? (l.minimised ? 'Most recent first. Reasons are not shown to counsellors.' : 'Most recent first, with the recorded reason') : undefined}
                >
                  {absences.length === 0 ? (
                    <p className="muted">No absences this term.</p>
                  ) : (
                    <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
                      <table>
                        <tbody>
                          {absences.map((a) => (
                            <tr key={a.date}>
                              <td>{fmtDay(a.date)}</td>
                              {!l.minimised && <td className="ink-2">{a.reason_code ? REASON_LABEL[a.reason_code] : '–'}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                {l.minimised ? (
                  <div className="note" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <EyeOff size={16} aria-hidden /> Absence reasons, check-in method, device and consent details are hidden for counsellors (data minimisation).
                  </div>
                ) : (
                  l.methods && (
                    <Card title="How check-ins were captured" sub="Days attended this term, by method">
                      <div className="bar-track" style={{ height: 18 }} role="img" aria-label="Capture method split">
                        {(['PALM_VEIN', 'AUTHORISED_MANUAL', 'QR'] as CaptureMethod[]).map((m) =>
                          l.methods?.[m] ? (
                            <span key={m} className="bar-fill" style={{ width: `${(l.methods[m]! / methodTotal) * 100}%`, background: METHOD_COLOR[m], borderRadius: 0 }} />
                          ) : null,
                        )}
                      </div>
                      <div className="legend" style={{ marginTop: 10 }}>
                        {(['PALM_VEIN', 'AUTHORISED_MANUAL', 'QR'] as CaptureMethod[]).map((m) => (
                          <span key={m}>
                            <Swatch color={METHOD_COLOR[m]} /> {METHOD_LABEL[m]} <b className="num">{l.methods?.[m] ?? 0}</b>
                          </span>
                        ))}
                      </div>
                      <p className="muted small" style={{ marginTop: 10 }}>
                        {s.palm_enrolled
                          ? `Palm enrolled ${s.enrolled_at ? fmtShort(s.enrolled_at) : ''}. Check-ins before that, and any QR or manual entries after it, are the fallback routes.`
                          : s.consent === 'DECLINED'
                            ? 'Guardian declined palm enrolment, so this learner uses a QR card.'
                            : 'Not palm-enrolled yet, so this learner uses a QR card.'}
                      </p>
                    </Card>
                  )
                )}
              </div>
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
}: {
  week: string
  byDate: Map<string, { status: AttendanceStatus }>
  termDays: string[]
}) {
  const days = termDays.filter((d) => weekOf(d) === week)
  return (
    <>
      <span className="wk">{fmtShort(week)}</span>
      {[1, 2, 3, 4, 5].map((wd) => {
        const d = days.find((x) => weekdayOf(x) === wd)
        if (!d) return <span key={wd} className="cell NONE" title="No school" />
        return <StatusCell key={wd} status={byDate.get(d)?.status ?? null} date={d} />
      })}
    </>
  )
}
