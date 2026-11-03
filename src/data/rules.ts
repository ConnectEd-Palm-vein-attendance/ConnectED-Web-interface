import type { AttendanceRecord, AttendanceStatus, SchoolClass, Student } from './types'

/** FR-07: configurable, rule-based (not ML) absence thresholds. */
export interface AbsenceRules {
  /** look-back window, in school days */
  windowDays: number
  /** flag when absences inside the window reach this */
  windowAbsences: number
  /** flag when a run of consecutive absences in the window reaches this */
  consecutive: number
  /** flag when term attendance rate falls below this percentage */
  termRateBelow: number
}

export const DEFAULT_RULES: AbsenceRules = {
  windowDays: 10,
  windowAbsences: 3,
  consecutive: 3,
  termRateBelow: 90,
}

/** Allowed range per rule; the Rules page and stored values are both held to it. */
export const RULE_LIMITS: Record<keyof AbsenceRules, [min: number, max: number]> = {
  windowDays: [5, 30],
  windowAbsences: [1, 15],
  consecutive: [2, 10],
  termRateBelow: [50, 99],
}

/** Coerce untrusted (e.g. localStorage) input into a valid rule set. */
export function sanitizeRules(raw: unknown): AbsenceRules {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const out = { ...DEFAULT_RULES }
  for (const k of Object.keys(RULE_LIMITS) as (keyof AbsenceRules)[]) {
    const v = Number(src[k])
    if (Number.isFinite(v)) out[k] = Math.min(RULE_LIMITS[k][1], Math.max(RULE_LIMITS[k][0], Math.round(v)))
  }
  out.windowAbsences = Math.min(out.windowAbsences, out.windowDays)
  out.consecutive = Math.min(out.consecutive, out.windowDays)
  return out
}

export type Severity = 'HIGH' | 'WATCH'
export type FollowUp = 'NEW' | 'CONTACTED' | 'RESOLVED'

export interface Flag {
  student: Student
  className: string
  termRate: number // 0–100
  windowAbsences: number
  longestRecentRun: number
  trailingRun: number
  lastAttended: string | null
  reasons: string[]
  severity: Severity
  recent: { date: string; status: AttendanceStatus }[]
  /** change in rate: last 20 school days vs the term before that, percentage points */
  trend: number | null
}

/** Attendance rate as used everywhere in the dashboard: (present + late) ÷ marked learner-days. */
export function rate(records: AttendanceRecord[]) {
  if (records.length === 0) return NaN
  const attended = records.filter((r) => r.status !== 'ABSENT').length
  return (attended / records.length) * 100
}

/**
 * Evaluate the rules for one learner. `history` is that learner's records for the
 * term up to the as-of date, sorted by date ascending.
 */
export function evaluate(
  student: Student,
  cls: SchoolClass,
  history: AttendanceRecord[],
  rules: AbsenceRules,
): Flag | null {
  if (history.length === 0) return null
  const window = history.slice(-rules.windowDays)
  const windowAbsences = window.filter((r) => r.status === 'ABSENT').length
  let longest = 0
  let run = 0
  for (const r of window) {
    run = r.status === 'ABSENT' ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  let trailing = 0
  for (let i = history.length - 1; i >= 0 && history[i].status === 'ABSENT'; i--) trailing++
  const termRate = rate(history)

  const reasons: string[] = []
  if (windowAbsences >= rules.windowAbsences)
    reasons.push(`${windowAbsences} absences in last ${rules.windowDays} days`)
  if (longest >= rules.consecutive) reasons.push(`${longest} days absent in a row`)
  if (termRate < rules.termRateBelow) reasons.push(`Term attendance ${termRate.toFixed(0)}%`)
  if (reasons.length === 0) return null

  const recentSlice = history.slice(-20)
  const before = history.slice(0, -20)
  const trend = before.length >= 10 ? rate(recentSlice) - rate(before) : null
  const lastAttended = [...history].reverse().find((r) => r.status !== 'ABSENT')?.date ?? null

  return {
    student,
    className: cls.name,
    termRate,
    windowAbsences,
    longestRecentRun: longest,
    trailingRun: trailing,
    lastAttended,
    reasons,
    severity: reasons.length >= 2 || termRate < 80 || trailing >= rules.consecutive ? 'HIGH' : 'WATCH',
    recent: recentSlice.map((r) => ({ date: r.date, status: r.status })),
    trend,
  }
}
