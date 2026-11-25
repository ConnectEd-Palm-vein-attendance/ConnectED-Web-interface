import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheck, ClipboardList, Info, MessageCircleQuestion, RotateCcw, Undo2 } from 'lucide-react'
import { getInsight, setInsightStatus, SEVERITY_LABEL, STATUS_LABEL, THEME_LABEL, type Insight, type InsightStatus } from '../../data/insights'
import { can, type Area } from '../../data/roles'
import type { Role } from '../../data/types'
import { fmtDay, fmtStamp } from '../../lib/format'
import { InsightChart } from './InsightVisual'
import { SEV_CLASS } from './InsightList'

const TYPE_LABEL: Record<string, string> = {
  week_change: 'Change this week',
  trend: 'Sustained trend',
  day_anomaly: 'Unusual day',
  weekday_effect: 'Weekday pattern',
  class_outlier: 'Class far from the rest',
  projection: 'End-of-term projection',
  silent_dropout: 'Possible dropout',
  chronic: 'Chronic absence',
  weekday_pattern: 'Learner weekday pattern',
  missing_registers: 'Missing registers',
  perfect_register: 'Suspiciously perfect register',
  device_silent: 'Device not syncing',
  sync_rejections: 'Rejected uploads',
  network_change: 'Change across schools',
  school_outlier: 'School far from the rest',
}

/** The question that digs further into each kind of finding. */
const FOLLOW_ON: Record<string, { q: string; label: string }> = {
  week_change: { q: 'change', label: 'See the week-by-week trend' },
  trend: { q: 'change', label: 'See the week-by-week trend' },
  day_anomaly: { q: 'reasons', label: 'See why learners were absent' },
  weekday_effect: { q: 'weekdays', label: 'Compare the weekdays' },
  weekday_pattern: { q: 'weekdays', label: 'Compare the weekdays' },
  class_outlier: { q: 'change', label: 'See how this class is changing' },
  projection: { q: 'whatif', label: 'Try a what-if for the rest of term' },
  silent_dropout: { q: 'follow_up', label: 'See everyone to follow up' },
  chronic: { q: 'below', label: 'Change the attendance level' },
  missing_registers: { q: 'registers', label: 'See which days are missing' },
}

/** A link into "Ask the registers", about the same class as the finding. */
function exploreLink(i: Insight, role: Role) {
  const f = i.schoolId ? FOLLOW_ON[i.type] : undefined
  if (!f) return null
  const q = new URLSearchParams({ view: 'ask', q: f.q })
  if (i.classId && role !== 'CLASS_TEACHER') q.set('class', i.classId)
  if (i.type === 'day_anomaly') q.set('period', 'week')
  return { to: `/insights?${q}`, label: f.label }
}

function linkArea(link: string): Area | null {
  if (link.startsWith('/classes')) return 'classes'
  if (link.startsWith('/learners') || link === '/early-warning') return 'early-warning'
  const a = link.slice(1) as Area
  return ['overview', 'capture', 'reports', 'schools'].includes(a) ? a : null
}
const LINK_LABEL = (link: string) =>
  link.startsWith('/classes/') ? 'Open the class register' : link.startsWith('/learners/') ? 'Open the learner' : link === '/early-warning' ? 'Open the early-warning list' : link === '/capture' ? 'Open capture & sync' : link === '/reports' ? 'Open the term report' : link === '/schools' ? 'Open all schools' : 'Open the overview'

export function InsightDetail({ insight: i, role }: { insight: Insight; role: Role }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const detail = useQuery({ queryKey: ['insight', i.key, i.status], queryFn: () => getInsight(i.key), retry: false })
  const act = useMutation({
    mutationFn: ({ status, note }: { status: InsightStatus; note?: string }) => setInsightStatus(i.key, status, note),
    onSuccess: () => {
      setNote('')
      setError(null)
      qc.invalidateQueries({ predicate: (q) => ['insights', 'insight', 'pulse'].includes(String(q.queryKey[0])) })
    },
    onError: (e) => setError((e as Error).message),
  })
  const v = i.evidence.visual
  const conf = typeof i.evidence.confidence === 'number' ? i.evidence.confidence : 1
  const area = i.link ? linkArea(i.link) : null
  const [params] = useSearchParams()
  // a system administrator looking across schools stays there: questions are about one school
  const further = params.get('scope') === 'all' ? null : exploreLink(i, role)

  return (
    <article className={`insight-detail sev-${SEV_CLASS[i.severity]}`} aria-labelledby={`h-${i.key}`}>
      <div className="insight-detail-meta">
        <span className={`badge ${SEV_CLASS[i.severity]}`}>{SEVERITY_LABEL[i.severity]}</span>
        <span className="muted small">
          {THEME_LABEL[i.theme]} · {TYPE_LABEL[i.type] ?? i.type}
          {i.schoolName && ` · ${i.schoolName}`}
        </span>
        {i.status !== 'OPEN' && <span className="badge neutral">{STATUS_LABEL[i.status]}</span>}
        {i.resurfaced && <span className="badge watch">Back: it got worse</span>}
      </div>
      <h2 id={`h-${i.key}`}>{i.title}</h2>
      <p className="ink-2">{i.body}</p>

      {v && (
        <div className="insight-detail-chart">
          <InsightChart v={v} />
        </div>
      )}

      {further && (
        <p style={{ marginTop: 10 }}>
          <Link className="btn" to={further.to}>
            <MessageCircleQuestion size={16} aria-hidden /> {further.label}
          </Link>
        </p>
      )}

      {i.action && (
        <div className="insight-do">
          <ClipboardList size={18} aria-hidden />
          <div>
            <b>What to do</b>
            <p>{i.action}</p>
            {i.link && area && can(role, area) && (
              <Link className="link-btn small" to={i.link}>
                {LINK_LABEL(i.link)} →
              </Link>
            )}
          </div>
        </div>
      )}

      <details className="insight-why">
        <summary>
          <Info size={15} aria-hidden /> How we know
        </summary>
        {i.why && <p>{i.why}</p>}
        <ul className="small muted">
          {i.periodStart && i.periodEnd && <li>Period: {i.periodStart === i.periodEnd ? fmtDay(i.periodStart) : `${fmtDay(i.periodStart)} to ${fmtDay(i.periodEnd)}`}</li>}
          <li>{conf >= 0.995 ? 'Based on every expected register.' : `Based on ${Math.round(conf * 100)}% of expected registers; the rest had not arrived.`}</li>
          {typeof i.evidence.affected === 'number' && i.evidence.affected > 0 && <li>Learners involved: {i.evidence.affected}</li>}
          {i.evidence.related?.length ? <li>Also seen as: {i.evidence.related.map((t) => TYPE_LABEL[t] ?? t).join(', ')} (merged here)</li> : null}
          <li>First noticed {fmtStamp(new Date(i.firstSeenAt).toISOString())}; rule-based and computed on this server from the registers, no outside service.</li>
        </ul>
      </details>

      <div className="insight-follow">
        <b>Follow-up</b>
        {i.status !== 'OPEN' && i.statusBy && (
          <p className="small">
            {STATUS_LABEL[i.status]} by {i.statusBy}
            {i.statusAt && `, ${fmtStamp(new Date(i.statusAt).toISOString())}`}
            {i.statusNote && <>: “{i.statusNote}”</>}
          </p>
        )}
        {i.shared ? (
          <p className="muted small">This is a school-wide check, so your head teacher manages its follow-up.</p>
        ) : (
          <>
            <textarea
              className="input"
              rows={2}
              maxLength={500}
              placeholder={i.status === 'OPEN' ? 'Add a note: who is following up, or why it can be set aside' : 'Add a note'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Follow-up note"
            />
            <div className="filters" style={{ margin: '8px 0 0' }}>
              {i.status !== 'ACKNOWLEDGED' && (
                <button className="btn primary" disabled={act.isPending} onClick={() => act.mutate({ status: 'ACKNOWLEDGED', note: note || undefined })}>
                  <CheckCheck size={16} aria-hidden /> We're handling it
                </button>
              )}
              {i.status !== 'DISMISSED' && (
                <button
                  className="btn"
                  disabled={act.isPending}
                  onClick={() => (note.trim() ? act.mutate({ status: 'DISMISSED', note }) : setError('Say why it can be set aside, so others know.'))}
                >
                  <Undo2 size={16} aria-hidden /> Set aside
                </button>
              )}
              {i.status !== 'OPEN' && (
                <button className="btn" disabled={act.isPending} onClick={() => act.mutate({ status: 'OPEN', note: note || undefined })}>
                  <RotateCcw size={16} aria-hidden /> Reopen
                </button>
              )}
            </div>
            {error && (
              <div className="form-error" role="alert" style={{ marginTop: 8 }}>
                {error}
              </div>
            )}
          </>
        )}
        {detail.data && detail.data.history.length > 0 && (
          <ol className="insight-history small">
            {detail.data.history.map((h, k) => (
              <li key={k}>
                <b>{STATUS_LABEL[h.status]}</b> · {h.actor} · {fmtStamp(new Date(h.at).toISOString())}
                {h.note && <span className="muted"> — {h.note}</span>}
              </li>
            ))}
          </ol>
        )}
        {!i.shared && (
          <p className="muted small" style={{ marginTop: 8 }}>
            Everyone who can see this finding sees its follow-up. Something set aside comes back if it gets worse.
          </p>
        )}
      </div>
    </article>
  )
}
