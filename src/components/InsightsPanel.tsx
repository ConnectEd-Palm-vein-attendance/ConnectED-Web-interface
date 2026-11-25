import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { getInsights } from '../data/insights'
import type { Role } from '../data/types'
import { Card } from './ui'
import { Pulse } from './insights/Pulse'
import { InsightRow } from './insights/InsightList'

/**
 * The top of the overview: how attendance is going in one sentence, and the three findings
 * that matter most, each opening in the Insights page. Renders nothing without live data.
 */
export function InsightsPanel({ role, schoolId, limit = 3, live = false }: { role: Role; schoolId?: string; limit?: number; live?: boolean }) {
  const navigate = useNavigate()
  const sid = role === 'SYSTEM_ADMIN' ? schoolId : undefined
  const q = useQuery({
    queryKey: ['insights', 'panel', sid ?? null, limit],
    queryFn: () => getInsights({ schoolId: sid, limit }),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
    enabled: live,
  })
  if (!live || q.error || !q.data) return null
  const { insights, counts } = q.data
  const active = counts.open + counts.acknowledged
  return (
    <div className="insights-panel">
      <Pulse schoolId={sid} compact />
      {insights.length > 0 && (
        <Card
          title={
            <span className="insights-title">
              <Sparkles size={18} aria-hidden /> What needs attention
            </span>
          }
          actions={
            <Link className="link-btn" to="/insights">
              All {active} insights →
            </Link>
          }
        >
          <div className="insight-rows">
            {insights.map((i) => (
              <InsightRow key={i.key} i={i} onSelect={() => navigate(`/insights?key=${encodeURIComponent(i.key)}`)} />
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
