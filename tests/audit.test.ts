// Tests: FR-10 (report test cases TC-13 audit part and TC-15) — rule changes, follow-up
// changes and refused requests are written to the audit log with actor, time and values.
import { beforeEach, describe, expect, it } from 'vitest'
import { authEvents } from '../src/auth/auth'
import { AccessDenied, getClassRegister, getLearner, getSchoolMeta, listAudit, listFlags, type Session } from '../src/data/api'
import { DEFAULT_RULES } from '../src/data/rules'
import { PILOT_SCHOOL_ID, SCHOOLS } from '../src/data/schools'
import { TERMS } from '../src/data/synthetic'
import { auditFollowUp, auditRuleChange } from '../src/state/audit'

const termId = TERMS[TERMS.length - 1].term_id
const otherSchool = SCHOOLS.find((s) => s.school_id !== PILOT_SCHOOL_ID)!.school_id
const as = (role: Session['role'], extra: Partial<Session> = {}): Session => ({
  role,
  teacherClassId: '',
  termId,
  schoolId: PILOT_SCHOOL_ID,
  homeSchoolId: PILOT_SCHOOL_ID,
  ...extra,
})

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('TC-15 rule and follow-up changes are audited', () => {
  it('records a threshold change with old and new values, visible to the head teacher', async () => {
    auditRuleChange(PILOT_SCHOOL_ID, DEFAULT_RULES, { ...DEFAULT_RULES, windowAbsences: 2, termRateBelow: 85 })
    const [ev] = authEvents()
    expect(ev.action).toBe('THRESHOLD_CHANGED')
    expect(ev.detail).toContain('Absences in window: 3 → 2')
    expect(ev.detail).toContain('Term rate below (%): 90 → 85')
    expect(ev.at).toBeTruthy()
    expect(ev.actor).toBeTruthy()

    const log = await listAudit(as('HEAD_TEACHER'))
    expect(log.some((e) => e.id === ev.id)).toBe(true)
  })

  it('records nothing when the rules are saved unchanged', () => {
    auditRuleChange(PILOT_SCHOOL_ID, DEFAULT_RULES, { ...DEFAULT_RULES })
    expect(authEvents()).toHaveLength(0)
  })

  it("files rule and follow-up changes under the school they were made at, not the viewer's home school", async () => {
    auditRuleChange(otherSchool, DEFAULT_RULES, { ...DEFAULT_RULES, consecutive: 4 })
    const [other] = await listFlags(as('ADMIN', { schoolId: otherSchool }), DEFAULT_RULES)
    auditFollowUp(otherSchool, other.student.student_id, 'NEW', 'RESOLVED')
    const [followUp, rule] = authEvents()
    expect(rule.school_id).toBe(otherSchool)
    expect(followUp.school_id).toBe(otherSchool)

    const otherLog = await listAudit(as('ADMIN', { schoolId: otherSchool }))
    expect(otherLog.some((e) => e.id === rule.id)).toBe(true)
    expect(otherLog.some((e) => e.id === followUp.id)).toBe(true)

    // The pilot's head teacher and the administrator viewing the pilot see neither.
    for (const log of [await listAudit(as('HEAD_TEACHER')), await listAudit(as('ADMIN'))]) {
      expect(log.some((e) => e.id === rule.id || e.id === followUp.id)).toBe(false)
    }
  })

  it('records a follow-up status change against the learner', async () => {
    const [flag] = await listFlags(as('HEAD_TEACHER'), DEFAULT_RULES)
    const st = flag.student
    auditFollowUp(PILOT_SCHOOL_ID, st.student_id, 'NEW', 'CONTACTED')
    const [ev] = authEvents()
    expect(ev.action).toBe('FLAG_STATUS_CHANGED')
    expect(ev.target).toBe(`${st.first_name} ${st.last_name} (${st.admission_no})`)
    expect(ev.detail).toBe('Follow-up: New → Contacted')
    const log = await listAudit(as('HEAD_TEACHER'))
    expect(log.some((e) => e.id === ev.id)).toBe(true)
  })
})

describe('TC-13 refused requests are audited', () => {
  it('records wrong-school, wrong-class, wrong-role and counsellor refusals', async () => {
    const classes = getSchoolMeta(as('HEAD_TEACHER')).classes
    const [own, other] = classes

    await expect(listFlags(as('HEAD_TEACHER', { schoolId: otherSchool }), DEFAULT_RULES)).rejects.toBeInstanceOf(AccessDenied)
    await expect(getClassRegister(as('CLASS_TEACHER', { teacherClassId: own.class_id }), other.class_id, 2)).rejects.toBeInstanceOf(AccessDenied)
    await expect(listAudit(as('COUNSELLOR'))).rejects.toBeInstanceOf(AccessDenied)

    const flagged = new Set((await listFlags(as('HEAD_TEACHER'), DEFAULT_RULES)).map((f) => f.student.student_id))
    let unflagged: string | undefined
    for (const c of classes) {
      const reg = await getClassRegister(as('HEAD_TEACHER'), c.class_id, 2)
      unflagged = reg.rows.map((r) => r.student.student_id).find((id) => !flagged.has(id))
      if (unflagged) break
    }
    await expect(getLearner(as('COUNSELLOR'), unflagged!, DEFAULT_RULES)).rejects.toBeInstanceOf(AccessDenied)

    const denied = authEvents().filter((e) => e.action === 'ACCESS_DENIED')
    expect(denied.map((e) => e.target)).toEqual(expect.arrayContaining([otherSchool, other.class_id, 'the audit log', unflagged]))
    expect(denied.map((e) => e.role)).toEqual(expect.arrayContaining(['HEAD_TEACHER', 'CLASS_TEACHER', 'COUNSELLOR']))
  })

  it('records a repeated refusal once within a minute', async () => {
    await expect(listAudit(as('COUNSELLOR'))).rejects.toBeInstanceOf(AccessDenied)
    await expect(listAudit(as('COUNSELLOR'))).rejects.toBeInstanceOf(AccessDenied)
    expect(authEvents().filter((e) => e.action === 'ACCESS_DENIED')).toHaveLength(1)
  })

  it('shows refusals to the administrator but not to the head teacher', async () => {
    await expect(listAudit(as('COUNSELLOR'))).rejects.toBeInstanceOf(AccessDenied)
    expect((await listAudit(as('ADMIN'))).some((e) => e.action === 'ACCESS_DENIED' && e.target === 'the audit log')).toBe(true)
    expect((await listAudit(as('HEAD_TEACHER'))).some((e) => e.action === 'ACCESS_DENIED')).toBe(false)
  })
})
