// Implements: FR-08, NFR-01
/*
 * One summary row per school for the Angaza network map. Pure functions over a school's
 * dataset, so the same code runs in the background worker (all schools) and could run on
 * a curated-fact table later. Figures are the same definitions the school pages use.
 */
import { evaluate, rate, type AbsenceRules } from './rules'
import { TERMS, weekOf } from './synthetic'
import type { SchoolData } from './store'
import type { Term } from './types'

export type SchoolStatus = 'ok' | 'watch' | 'attention'

export interface Issue {
  level: 'attention' | 'watch'
  text: string
}

export interface TermSummary {
  /** learner-days with a register mark this term */
  marked: number
  termRate: number
  prevRate: number | null
  lastDay: string
  lastDayRate: number
  flagged: number
  highFlags: number
  chronic: number
  /** share of attended learner-days captured by palm in the last 10 school days */
  palmShare: number
  medianSyncMin: number
  worstDevice: { label: string; fallback: number } | null
  weekly: { week: string; rate: number }[]
  issues: Issue[]
  status: SchoolStatus
}

export interface SchoolSummary {
  school_id: string
  learners: number
  classes: number
  devices: number
  palmGoLive: string | null
  palmEnrolled: number
  consentPending: number
  grantedNotEnrolled: number
  byTerm: Record<string, TermSummary>
}

/**
 * Proposed thresholds for the map colours. Like the KPI definitions, these need the
 * Attendance Tracker product owner's approval before they are used for decisions.
 */
export const NETWORK_THRESHOLDS = {
  attentionRateBelow: 92,
  watchRateBelow: 94,
  watchDropPts: 2,
  attentionHighFlagShare: 15,
  attentionFallback: 12,
  watchSyncMin: 120,
  watchConsentPending: 15,
}

const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000
function median(xs: number[]) {
  if (xs.length === 0) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function termSummary(d: SchoolData, t: Term, prev: Term | undefined, rules: AbsenceRules, current: number) {
  const { ds, classById, historyFor, studentById } = d
  const inTerm = (date: string, x: Term) => date >= x.start && date <= x.end
  const recs = ds.records.filter((r) => inTerm(r.date, t))
  const days = ds.schoolDays[t.term_id]
  const lastDay = days[days.length - 1]
  const recent = new Set(days.slice(-10))
  const onRoll = ds.students.filter((st) => !st.left_on || st.left_on > t.end)

  let flagged = 0
  let highFlags = 0
  let chronic = 0
  for (const st of onRoll) {
    const h = historyFor(st.student_id, t)
    if (rate(h) < 90) chronic++
    const f = evaluate(st, classById.get(st.class_id)!, h, rules)
    if (f) {
      flagged++
      if (f.severity === 'HIGH') highFlags++
    }
  }

  const recentAttended = recs.filter((r) => recent.has(r.date) && r.capture_method)
  const palmShare = recentAttended.length
    ? (recentAttended.filter((r) => r.capture_method === 'PALM_VEIN').length / recentAttended.length) * 100
    : NaN

  // Fallback among learners who could have used palm that day, per class phone.
  let worstDevice: TermSummary['worstDevice'] = null
  for (const dev of ds.devices) {
    const eligible = recentAttended.filter((r) => {
      if (r.capture_device_id !== dev.device_id) return false
      const st = studentById.get(r.student_id)!
      return st.palm_enrolled && st.enrolled_at !== null && st.enrolled_at <= r.date
    })
    if (eligible.length < 20) continue
    const fb = (eligible.filter((r) => r.capture_method !== 'PALM_VEIN').length / eligible.length) * 100
    if (!worstDevice || fb > worstDevice.fallback) worstDevice = { label: dev.label, fallback: fb }
  }

  const weeks = [...new Set(days.map(weekOf))]
  const byWeek = new Map<string, { a: number; n: number }>()
  for (const r of recs) {
    const w = weekOf(r.date)
    const x = byWeek.get(w) ?? { a: 0, n: 0 }
    x.n++
    if (r.status !== 'ABSENT') x.a++
    byWeek.set(w, x)
  }

  const termRate = rate(recs)
  const prevRecs = prev ? ds.records.filter((r) => inTerm(r.date, prev)) : []
  const prevRate = prev && prevRecs.length ? rate(prevRecs) : null
  const medianSyncMin = median(recs.map((r) => minutes(r.captured_at ?? r.marked_at, r.synced_at)))

  const T = NETWORK_THRESHOLDS
  const issues: Issue[] = []
  if (termRate < T.attentionRateBelow) issues.push({ level: 'attention', text: `Attendance ${termRate.toFixed(1)}% this term (below ${T.attentionRateBelow}%)` })
  else if (termRate < T.watchRateBelow) issues.push({ level: 'watch', text: `Attendance ${termRate.toFixed(1)}% this term (below ${T.watchRateBelow}%)` })
  if (prevRate !== null && termRate - prevRate <= -T.watchDropPts)
    issues.push({ level: 'watch', text: `Down ${(prevRate - termRate).toFixed(1)} pts on last term` })
  const highShare = onRoll.length ? (highFlags / onRoll.length) * 100 : 0
  if (highShare >= T.attentionHighFlagShare)
    issues.push({ level: 'attention', text: `${highFlags} learners flagged high priority (${highShare.toFixed(0)}% of the roll)` })
  if (worstDevice && worstDevice.fallback > T.attentionFallback)
    issues.push({ level: 'attention', text: `${worstDevice.label}: ${worstDevice.fallback.toFixed(0)}% of palm-enrolled learners fell back to QR or manual in the last 10 days` })
  if (medianSyncMin > T.watchSyncMin) issues.push({ level: 'watch', text: `Records usually reach the server hours after capture (median ${(medianSyncMin / 60).toFixed(1)} h)` })
  const pendingShare = onRoll.length ? (current / onRoll.length) * 100 : 0
  if (d.ds.palmGoLive && pendingShare > T.watchConsentPending) issues.push({ level: 'watch', text: `${current} learners still without a recorded guardian consent decision` })

  const status: SchoolStatus = issues.some((i) => i.level === 'attention') ? 'attention' : issues.length ? 'watch' : 'ok'
  const lastRecs = recs.filter((r) => r.date === lastDay)
  return {
    marked: recs.length,
    termRate,
    prevRate,
    lastDay,
    lastDayRate: rate(lastRecs),
    flagged,
    highFlags,
    chronic,
    palmShare,
    medianSyncMin,
    worstDevice,
    weekly: weeks.map((w) => {
      const x = byWeek.get(w)
      return { week: w, rate: x && x.n ? (x.a / x.n) * 100 : NaN }
    }),
    issues,
    status,
  } satisfies TermSummary
}

export function summariseSchool(d: SchoolData, rules: AbsenceRules): SchoolSummary {
  const { ds } = d
  const current = ds.students.filter((x) => !x.left_on)
  const consentPending = current.filter((x) => x.consent === 'PENDING').length
  const byTerm: Record<string, TermSummary> = {}
  TERMS.forEach((t, i) => {
    byTerm[t.term_id] = termSummary(d, t, TERMS[i - 1], rules, consentPending)
  })
  return {
    school_id: ds.school.school_id,
    learners: current.length,
    classes: ds.classes.length,
    devices: ds.devices.length,
    palmGoLive: ds.palmGoLive,
    palmEnrolled: current.filter((x) => x.palm_enrolled).length,
    consentPending,
    grantedNotEnrolled: current.filter((x) => x.consent === 'GRANTED' && !x.palm_enrolled).length,
    byTerm,
  }
}
