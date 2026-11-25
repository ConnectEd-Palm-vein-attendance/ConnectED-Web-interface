import { AlertTriangle, Database, TrendingDown, TrendingUp, Users } from 'lucide-react'
import { STATUS_LABEL, THEME_LABEL, type Insight, type InsightSeverity } from '../../data/insights'
import { InsightThumb } from './InsightVisual'

// eslint-disable-next-line react-refresh/only-export-components
export const SEV_CLASS: Record<InsightSeverity, 'high' | 'watch' | 'neutral'> = { HIGH: 'high', MEDIUM: 'watch', LOW: 'neutral' }
const NEW_MS = 48 * 3600_000

function icon(i: Insight) {
  if (i.theme === 'data') return <Database size={16} aria-hidden />
  if (i.theme === 'learners') return <Users size={16} aria-hidden />
  const d = i.evidence.delta
  if (typeof d === 'number' && d > 0) return <TrendingUp size={16} aria-hidden />
  if (['week_change', 'trend', 'network_change', 'projection'].includes(i.type)) return <TrendingDown size={16} aria-hidden />
  return <AlertTriangle size={16} aria-hidden />
}

/** One row of the insight list: severity, the short label, what it's about, a small picture. */
export function InsightRow({ i, selected, onSelect, showSchool }: { i: Insight; selected?: boolean; onSelect: () => void; showSchool?: boolean }) {
  const isNew = Date.now() - new Date(i.firstSeenAt).getTime() < NEW_MS
  return (
    <button type="button" className={`insight-row sev-${SEV_CLASS[i.severity]} ${selected ? 'selected' : ''} st-${i.status.toLowerCase()}`} onClick={onSelect} aria-pressed={selected}>
      <span className="insight-icon">{icon(i)}</span>
      <span className="insight-row-main">
        <span className="insight-row-title">{i.short}</span>
        <span className="insight-row-sub">{i.title !== i.short ? i.title : i.body}</span>
        <span className="insight-row-meta">
          <span className={`sev-dot ${SEV_CLASS[i.severity]}`} aria-hidden />
          {i.severity === 'HIGH' ? 'Act now' : i.severity === 'MEDIUM' ? 'Look into' : 'Note'} · {THEME_LABEL[i.theme]}
          {showSchool && ` · ${i.schoolName ?? 'All schools'}`}
          {i.status !== 'OPEN' && <span className="badge neutral">{STATUS_LABEL[i.status]}</span>}
          {i.resurfaced && <span className="badge watch">Back</span>}
          {isNew && i.status === 'OPEN' && <span className="badge ok">New</span>}
        </span>
      </span>
      <InsightThumb v={i.evidence.visual} />
    </button>
  )
}
