// Implements: FR-07
import { useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { listFlags } from '../data/api'
import { DEFAULT_RULES, type AbsenceRules } from '../data/rules'
import { useSession } from '../state/session'
import { Card, Denied, PageHead, useApi } from '../components/ui'

interface RuleDef {
  key: keyof AbsenceRules
  title: string
  help: string
  min: number
  max: number
  unit: string
}

const DEFS: RuleDef[] = [
  { key: 'windowDays', title: 'Look-back window', help: 'How many recent school days the first two rules look at.', min: 5, max: 30, unit: 'days' },
  { key: 'windowAbsences', title: 'Recent absences', help: 'Flag a learner who misses this many days inside the window.', min: 1, max: 15, unit: 'absences' },
  { key: 'consecutive', title: 'Absent in a row', help: 'Flag a run of consecutive absences inside the window.', min: 2, max: 10, unit: 'days' },
  { key: 'termRateBelow', title: 'Term attendance', help: 'Flag a learner whose attendance for the term falls below this.', min: 50, max: 99, unit: '%' },
]

/** Each school has its own rules: a fresh editor per school, so a draft never carries over to another school. */
export default function Rules() {
  const { session } = useSession()
  return <RulesEditor key={session.schoolId} />
}

function RulesEditor() {
  const { session, rules, setRules, schoolMeta } = useSession()
  const [draft, setDraft] = useState<AbsenceRules>(rules)
  const [saved, setSaved] = useState(false)
  const current = useApi(['flags', session, rules], () => listFlags(session, rules))
  const preview = useApi(['flags', session, draft], () => listFlags(session, draft))

  if (session.role !== 'HEAD_TEACHER' && session.role !== 'ADMIN') return <Denied message="Only the head teacher or an administrator can change the absence rules." />

  const changed = JSON.stringify(draft) !== JSON.stringify(rules)
  const set = (k: keyof AbsenceRules, v: number) => {
    const def = DEFS.find((d) => d.key === k)!
    setSaved(false)
    setDraft((d) => {
      const next = { ...d, [k]: Math.min(def.max, Math.max(def.min, v)) }
      if (next.windowAbsences > next.windowDays) next.windowAbsences = next.windowDays
      if (next.consecutive > next.windowDays) next.consecutive = next.windowDays
      return next
    })
  }

  return (
    <>
      <PageHead
        title="Absence rules"
        sub={`The thresholds that decide who appears on the early-warning list at ${schoolMeta.school.name}. A learner is flagged when any one rule is met.`}
      />
      <div className="grid two-one">
        <Card title="Thresholds">
          {DEFS.map((d) => (
            <div className="rule" key={d.key}>
              <div>
                <h3>{d.title}</h3>
                <p className="muted small">{d.help}</p>
              </div>
              <div className="stepper">
                <button className="btn icon" onClick={() => set(d.key, draft[d.key] - 1)} aria-label={`Decrease ${d.title}`}>
                  <Minus size={16} />
                </button>
                <input
                  className="input num"
                  type="number"
                  value={draft[d.key]}
                  min={d.min}
                  max={d.max}
                  onChange={(e) => set(d.key, Number(e.target.value))}
                  aria-label={d.title}
                />
                <button className="btn icon" onClick={() => set(d.key, draft[d.key] + 1)} aria-label={`Increase ${d.title}`}>
                  <Plus size={16} />
                </button>
                <span className="muted small" style={{ width: 64 }}>
                  {d.unit}
                </span>
              </div>
            </div>
          ))}
          <div className="filters" style={{ marginTop: 16, marginBottom: 0 }}>
            <button
              className="btn primary"
              disabled={!changed}
              onClick={() => {
                setRules(draft)
                setSaved(true)
              }}
            >
              Save rules
            </button>
            <button className="btn" onClick={() => { setDraft(DEFAULT_RULES); setSaved(false) }}>
              <RotateCcw size={16} /> Defaults
            </button>
            {saved && <span className="badge ok">Saved</span>}
          </div>
        </Card>

        <div className="grid" style={{ alignContent: 'start' }}>
          <Card title="Effect of these settings">
            <div className="tile">
              <div className="label">Learners that would be flagged</div>
              <div className="value">
                {preview.data?.length ?? '…'}
              </div>
              <div className="sub">
                Currently {current.data?.length ?? '…'} with the saved rules
                {preview.data && current.data && preview.data.length !== current.data.length && (
                  <>
                    {' '}
                    (
                    <span className={preview.data.length > current.data.length ? 'delta-down' : 'delta-up'}>
                      {preview.data.length > current.data.length ? '+' : '−'}
                      {Math.abs(preview.data.length - current.data.length)}
                    </span>
                    )
                  </>
                )}
              </div>
            </div>
          </Card>
          <div className="note">
            Rules are deliberately simple and explainable (FR-07). In the CSG platform the Attendance Tracker product owner
            approves threshold changes, and each change is written to the audit log. Each school has its own rules. In this prototype
            they are kept in your browser only, and each change you apply is recorded in this school's audit log with the old and new
            values.
          </div>
        </div>
      </div>
    </>
  )
}
