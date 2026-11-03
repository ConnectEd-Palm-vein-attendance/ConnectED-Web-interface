// Tests: FR-09, NFR-04 (report test cases TC-13 and TC-14) — tenancy, role, assigned-class
// and counsellor field-minimisation checks in the data-access module, over the synthetic pilot.
import { beforeAll, describe, expect, it } from 'vitest'
import { AccessDenied, getCaptureQuality, getClassRegister, getLearner, getSchoolMeta, getTermReport, listAudit, listFlags, type Session } from '../src/data/api'
import { DEFAULT_RULES } from '../src/data/rules'
import { PILOT_SCHOOL_ID, SCHOOLS } from '../src/data/schools'
import { TERMS } from '../src/data/synthetic'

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

let classes: { class_id: string }[]
beforeAll(() => {
  classes = getSchoolMeta(as('HEAD_TEACHER')).classes
  expect(classes.length).toBeGreaterThan(1)
})

describe('TC-13 tenancy and class assignment', () => {
  it("refuses a class teacher another class's register but allows their own", async () => {
    const [own, other] = classes
    const teacher = as('CLASS_TEACHER', { teacherClassId: own.class_id })
    await expect(getClassRegister(teacher, other.class_id, 2)).rejects.toBeInstanceOf(AccessDenied)
    const reg = await getClassRegister(teacher, own.class_id, 2)
    expect(reg.cls.class_id).toBe(own.class_id)
  })

  it("refuses school staff another school's data", async () => {
    for (const role of ['HEAD_TEACHER', 'CLASS_TEACHER', 'COUNSELLOR'] as const) {
      const s = as(role, { schoolId: otherSchool, teacherClassId: classes[0].class_id })
      await expect(listFlags(s, DEFAULT_RULES)).rejects.toBeInstanceOf(AccessDenied)
      expect(() => getSchoolMeta(s)).toThrow(AccessDenied)
    }
  })

  it('lets the network administrator open another school', async () => {
    const admin = as('ADMIN', { schoolId: otherSchool })
    await expect(listFlags(admin, DEFAULT_RULES)).resolves.toBeInstanceOf(Array)
  })

  it('limits a class teacher to flags from their own class', async () => {
    const own = classes[0].class_id
    const flags = await listFlags(as('CLASS_TEACHER', { teacherClassId: own }), DEFAULT_RULES)
    expect(flags.every((f) => f.student.class_id === own)).toBe(true)
  })

  it('refuses the audit log to class teachers and counsellors', async () => {
    await expect(listAudit(as('CLASS_TEACHER', { teacherClassId: classes[0].class_id }))).rejects.toBeInstanceOf(AccessDenied)
    await expect(listAudit(as('COUNSELLOR'))).rejects.toBeInstanceOf(AccessDenied)
  })
})

describe('TC-14 counsellor sees only the risk list, with minimised fields', () => {
  it('refuses an unflagged learner and minimises a flagged one', async () => {
    const head = as('HEAD_TEACHER')
    const flags = await listFlags(head, DEFAULT_RULES)
    expect(flags.length).toBeGreaterThan(0)
    const flaggedIds = new Set(flags.map((f) => f.student.student_id))

    let unflagged: string | undefined
    for (const c of classes) {
      const reg = await getClassRegister(head, c.class_id, 2)
      unflagged = reg.rows.map((r) => r.student.student_id).find((id) => !flaggedIds.has(id))
      if (unflagged) break
    }
    expect(unflagged).toBeDefined()

    const counsellor = as('COUNSELLOR')
    await expect(getLearner(counsellor, unflagged!, DEFAULT_RULES)).rejects.toBeInstanceOf(AccessDenied)

    const view = await getLearner(counsellor, flags[0].student.student_id, DEFAULT_RULES)
    expect(view.minimised).toBe(true)
    expect(view.methods).toBeNull()
    expect(view.history.every((h) => h.reason_code === null && h.method === null)).toBe(true)
    expect(view.student.consent).toBeUndefined()
    expect(view.student.palm_enrolled).toBeUndefined()

    const full = await getLearner(head, flags[0].student.student_id, DEFAULT_RULES)
    expect(full.minimised).toBe(false)
    expect(full.student.consent).toBeDefined()
  })

  it('leaves consent and enrolment fields out of the risk list itself', async () => {
    const flags = await listFlags(as('COUNSELLOR'), DEFAULT_RULES)
    expect(flags.length).toBeGreaterThan(0)
    for (const f of flags) {
      expect(Object.keys(f.student)).not.toEqual(expect.arrayContaining(['consent']))
      expect('palm_enrolled' in f.student).toBe(false)
      expect('enrolled_at' in f.student).toBe(false)
    }
    // Other roles still get the full record.
    const [head] = await listFlags(as('HEAD_TEACHER'), DEFAULT_RULES)
    expect(head.student.consent).toBeDefined()
  })

  it('keeps the counsellor on the current term, whatever term the request names', async () => {
    const earlier = TERMS[0].term_id
    expect(earlier).not.toBe(termId)
    const current = new Set((await listFlags(as('HEAD_TEACHER'), DEFAULT_RULES)).map((f) => f.student.student_id))
    const lastTerm = await listFlags(as('HEAD_TEACHER', { termId: earlier }), DEFAULT_RULES)
    const onlyLastTerm = lastTerm.find((f) => !current.has(f.student.student_id))
    expect(onlyLastTerm).toBeDefined()

    // Asking for the earlier term still returns the current list, and the learner flagged only then stays closed.
    const counsellor = as('COUNSELLOR', { termId: earlier })
    const list = await listFlags(counsellor, DEFAULT_RULES)
    expect(new Set(list.map((f) => f.student.student_id))).toEqual(current)
    await expect(getLearner(counsellor, onlyLastTerm!.student.student_id, DEFAULT_RULES)).rejects.toBeInstanceOf(AccessDenied)
  })
})

describe('Learner profile: last school day', () => {
  it("reports an unflagged learner's absence on the last school day instead of saying they attended", async () => {
    const head = as('HEAD_TEACHER')
    const flagged = new Set((await listFlags(head, DEFAULT_RULES)).map((f) => f.student.student_id))
    let checked = 0
    for (const c of classes) {
      const reg = await getClassRegister(head, c.class_id, 99)
      const day = reg.days[reg.days.length - 1]
      for (const row of reg.rows) {
        if (flagged.has(row.student.student_id) || row.cells[day] !== 'ABSENT') continue
        const l = await getLearner(head, row.student.student_id, DEFAULT_RULES)
        expect(l.flag).toBeNull()
        expect(l.lastSchoolDay).toMatchObject({ marked: true, status: 'ABSENT' })
        expect(l.lastSchoolDay.absentRun).toBeGreaterThan(0)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('says a leaver was not marked, rather than that they attended', async () => {
    const head = as('HEAD_TEACHER')
    for (const c of classes) {
      const reg = await getClassRegister(head, c.class_id, 99)
      const leaver = reg.rows.find((r) => r.student.left_on)
      if (!leaver) continue
      const l = await getLearner(head, leaver.student.student_id, DEFAULT_RULES)
      expect(l.lastSchoolDay.marked).toBe(false)
      expect(l.lastSchoolDay.absentRun).toBe(0)
      return
    }
    throw new Error('no leaver in the pilot data')
  })
})

describe('QR-only schools, term reports and missing classes', () => {
  it('shows no palm identification results or palm scanners at a QR-only school', async () => {
    const qrOnly = SCHOOLS.find((x) => !x.palmGoLive)!
    const c = await getCaptureQuality(as('ADMIN', { schoolId: qrOnly.school_id }))
    expect(c.palmGoLive).toBeNull()
    expect(c.identification).toBeNull()
    expect(c.devices.every((d) => d.platform === 'Android · QR camera')).toBe(true)

    const pilot = await getCaptureQuality(as('ADMIN'))
    expect(pilot.palmGoLive).toBeTruthy()
    expect(pilot.identification).not.toBeNull()
  })

  it("marks 'on roll' for the selected term, not today", async () => {
    const t2 = TERMS[TERMS.length - 2].term_id
    const leaverIn = async (id: string) => {
      const r = await getTermReport(as('HEAD_TEACHER', { termId: id }), DEFAULT_RULES)
      return r.learnerRows.find((l) => l.student.left_on)
    }
    expect((await leaverIn(termId))?.onRoll).toBe(false)
    expect((await leaverIn(t2))?.onRoll).toBe(true)
  })

  it('tells an administrator a class does not exist, rather than that it is not assigned', async () => {
    await expect(getClassRegister(as('ADMIN'), 'CLS-NOPE', 2)).rejects.toThrow('Class not found.')
  })
})
