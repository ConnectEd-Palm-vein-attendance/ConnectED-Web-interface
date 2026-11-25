import { useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { listFlags } from '../data/api'
import { DEFAULT_RULES, type AbsenceRules } from '../data/rules'
import { can } from '../data/roles'
import { useSession } from '../state/session'
import { Card, Denied, PageHead, useApi } from '../components/ui'
import { liveFlags, previewFlags, useLive } from '../data/live'
import { schoolById } from '../data/schools'
import { fmtStamp } from '../lib/format'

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

export default function Rules() {
  const { session, rules, setRules, rulesInfo } = useSession()
  const [draft, setDraft] = useState<AbsenceRules>(rules)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // the draft starts again from the saved rules when they arrive, change, or the school changes
  const source = `${session.schoolId}|${JSON.stringify(rules)}`
  const [draftOf, setDraftOf] = useState(source)
  if (draftOf !== source) {
    if (!draftOf.startsWith(`${session.schoolId}|`)) {
      setSaved(false)
      setError(null)
    }
    setDraftOf(source)
    setDraft(rules)
  }
  const live = useLive(session) === true
  // the effect is measured on the school's real registers once it has them, else on the demo data
  const current = useApi(['rules-current', live, session, rules], async () => (live ? (await liveFlags(session)).flags : await listFlags(session, rules)))
  const preview = useApi(['rules-preview', live, session, draft], async () => (live ? (await previewFlags(session, draft)).flags : await listFlags(session, draft)))
  const schoolName = schoolById(session.schoolId)?.name ?? session.schoolId
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await setRules(draft)
      setSaved(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!can(session.role, 'rules')) return <Denied message="Only the head teacher or an administrator can change the absence rules." />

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
        sub={`The thresholds that decide who appears on the early-warning list for ${schoolName}. A learner is flagged when any one rule is met.`}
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
              disabled={!changed || saving || rulesInfo.loading}
              onClick={save}
            >
              {saving ? 'Saving…' : 'Save rules'}
            </button>
            <button className="btn" onClick={() => { setDraft(DEFAULT_RULES); setSaved(false) }}>
              <RotateCcw size={16} /> Defaults
            </button>
            {saved && !changed && <span className="badge ok">Saved</span>}
          </div>
          {error && (
            <div className="form-error" role="alert" style={{ marginTop: 12 }}>
              {error}
            </div>
          )}
          <p className="muted small" style={{ marginTop: 12 }}>
            {!rulesInfo.shared
              ? 'The server is not reachable, so these rules are kept in this browser only.'
              : rulesInfo.isDefault
                ? 'This school is using the default rules.'
                : `Last changed by ${rulesInfo.updatedBy ?? 'someone'}${rulesInfo.updatedAt ? `, ${fmtStamp(new Date(rulesInfo.updatedAt).toISOString())}` : ''}.`}
          </p>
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
            Rules are deliberately simple and explainable (FR-07). They apply to everyone at {schoolName}: the early-warning list, learner pages and
            the insight cards all flag on them, and the analysis re-runs within a minute of a change. Each change is recorded with who made it.
            {live ? ' The effect above is counted on this school’s synced registers.' : ' The effect above is counted on the demo data until this school syncs.'}
          </div>
        </div>
      </div>
    </>
  )
}
