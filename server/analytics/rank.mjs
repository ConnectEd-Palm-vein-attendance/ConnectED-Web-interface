/*
 * Orders findings by how much they matter:
 *
 *   score = severity weight × (1 + log2(1 + learners affected)) × size of the effect × trust in the data
 *
 * Size is each detector's "how far past its threshold" (1 = just at it), capped so one huge
 * number can't bury everything else. Trust is the share of expected registers behind the
 * finding, so a dramatic change on half the data ranks below a solid one on all of it.
 * Overlapping findings about the same place (a sudden drop and a sustained decline) collapse
 * into the stronger one, which keeps the other as `related`.
 */
import { clamp } from './stats.mjs'

const WEIGHT = { HIGH: 4, MEDIUM: 2, LOW: 1 }
const MOVEMENT = new Set(['week_change', 'trend'])
// A child who may have left school matters more than their head count suggests.
const PRIORITY = { silent_dropout: 2.5 }

export const score = (f) =>
  WEIGHT[f.severity] *
  (PRIORITY[f.type] ?? 1) *
  (1 + Math.log2(1 + Math.max(0, f.affected))) *
  clamp(f.magnitude, 0.5, 3) *
  (0.5 + 0.5 * clamp(f.confidence, 0, 1))

export function rank(findings) {
  const scored = findings.map((f) => ({ ...f, score: Math.round(score(f) * 1000) / 1000 }))
  const best = new Map()
  const rest = []
  for (const f of scored) {
    if (!MOVEMENT.has(f.type)) {
      rest.push(f)
      continue
    }
    const k = `${f.schoolId}|${f.classId}`
    const cur = best.get(k)
    if (!cur) best.set(k, f)
    else if (f.score > cur.score) best.set(k, { ...f, related: [...(cur.related ?? []), { type: cur.type, evidence: cur.evidence }] })
    else cur.related = [...(cur.related ?? []), { type: f.type, evidence: f.evidence }]
  }
  // the stronger finding can change from run to run; a shared follow-up must not go with it
  const moved = [...best.values()].map((f) => ({ ...f, key: f.key.replace(/^(week_change|trend):/, 'movement:') }))
  return [...rest, ...moved].sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
}
