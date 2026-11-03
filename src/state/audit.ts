// Implements: FR-10
// Audit entries for changes made on the dashboard: absence thresholds and follow-up status.
// Each entry carries the old and new values. Sign-in events and refused requests are
// recorded by the auth and data-access modules.
import { recordAudit } from '../auth/auth'
import type { AbsenceRules, FollowUp } from '../data/rules'
import { schoolData } from '../data/store'

const RULE_LABEL: Record<keyof AbsenceRules, string> = {
  windowDays: 'Window (school days)',
  windowAbsences: 'Absences in window',
  consecutive: 'Consecutive absences',
  termRateBelow: 'Term rate below (%)',
}

const FOLLOW_UP_LABEL: Record<FollowUp, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  RESOLVED: 'Resolved',
}

/** Records one THRESHOLD_CHANGED entry in the school's log, listing each changed value; nothing if nothing changed. */
export function auditRuleChange(schoolId: string, prev: AbsenceRules, next: AbsenceRules) {
  const changes = (Object.keys(RULE_LABEL) as (keyof AbsenceRules)[])
    .filter((k) => prev[k] !== next[k])
    .map((k) => `${RULE_LABEL[k]}: ${prev[k]} → ${next[k]}`)
  if (changes.length === 0) return
  recordAudit('THRESHOLD_CHANGED', 'Absence rules', changes.join('; '), { schoolId })
}

/** Records a FLAG_STATUS_CHANGED entry when a learner's follow-up status changes. */
export function auditFollowUp(schoolId: string, studentId: string, prev: FollowUp, next: FollowUp) {
  if (prev === next) return
  const st = schoolData(schoolId)?.studentById.get(studentId)
  const target = st ? `${st.first_name} ${st.last_name} (${st.admission_no})` : studentId
  recordAudit('FLAG_STATUS_CHANGED', target, `Follow-up: ${FOLLOW_UP_LABEL[prev]} → ${FOLLOW_UP_LABEL[next]}`, { schoolId })
}
