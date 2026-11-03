// Tests: FR-07 (report test case TC-10) — rule-based absence flagging.
import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, evaluate, rate } from '../src/data/rules'
import type { AttendanceRecord, AttendanceStatus, SchoolClass, Student } from '../src/data/types'

const cls = { class_id: 'C1', name: 'Test class', grade: 1, teacher_id: 'T1' } as SchoolClass
const student = { student_id: 'S1', first_name: 'Test', last_name: 'Learner', class_id: 'C1' } as Student

/** One record per school day; `absentDays` are 1-based day numbers. */
function history(days: number, absentDays: number[], late: number[] = []): AttendanceRecord[] {
  return Array.from({ length: days }, (_, i) => {
    const day = i + 1
    const status: AttendanceStatus = absentDays.includes(day) ? 'ABSENT' : late.includes(day) ? 'LATE' : 'PRESENT'
    const date = new Date(Date.UTC(2026, 7, 24 + i)).toISOString().slice(0, 10)
    return { attendance_id: `A${day}`, student_id: 'S1', class_id: 'C1', date, status } as AttendanceRecord
  })
}

describe('attendance rate', () => {
  it('counts present and late as attended', () => {
    expect(rate(history(10, [3], [5, 6]))).toBe(90)
  })
  it('is NaN with no marked days', () => {
    expect(rate([])).toBeNaN()
  })
})

describe('TC-10 rule engine with default thresholds', () => {
  it('flags WATCH for 3 non-consecutive absences in the last 10 days with term rate >= 90%', () => {
    const f = evaluate(student, cls, history(40, [32, 35, 38]), DEFAULT_RULES)
    expect(f).not.toBeNull()
    expect(f!.windowAbsences).toBe(3)
    expect(f!.reasons).toHaveLength(1)
    expect(f!.severity).toBe('WATCH')
  })

  it('flags HIGH for a trailing run of 3 absences with term rate below 80%', () => {
    const f = evaluate(student, cls, history(20, [5, 9, 18, 19, 20]), DEFAULT_RULES)
    expect(f).not.toBeNull()
    expect(f!.termRate).toBe(75)
    expect(f!.trailingRun).toBe(3)
    expect(f!.severity).toBe('HIGH')
  })

  it('does not flag 2 absences with term rate of 95%', () => {
    expect(evaluate(student, cls, history(40, [12, 35]), DEFAULT_RULES)).toBeNull()
  })

  it('does not flag just below each threshold (2 in window, 2 in a row, 90% exactly)', () => {
    // 4 absences in 40 days = 90.0%, which is not below 90; 2 of them consecutive inside the window.
    expect(evaluate(student, cls, history(40, [3, 8, 36, 37]), DEFAULT_RULES)).toBeNull()
  })

  it('flags on term rate alone when the recent window is clean', () => {
    const f = evaluate(student, cls, history(20, [1, 3, 5]), DEFAULT_RULES)
    expect(f).not.toBeNull()
    expect(f!.reasons).toEqual(['Term attendance 85.0%'])
    expect(f!.severity).toBe('WATCH')
  })

  it('applies changed thresholds', () => {
    const rules = { ...DEFAULT_RULES, windowAbsences: 2 }
    expect(evaluate(student, cls, history(40, [33, 37]), rules)?.severity).toBe('WATCH')
  })

  it('never shows a rate just under the threshold as the threshold itself', () => {
    // 5 absences in 49 days = 89.8%: below 90, so the label must not read "90%".
    const f = evaluate(student, cls, history(49, [1, 10, 20, 30, 40]), DEFAULT_RULES)
    expect(f!.reasons.find((r) => r.startsWith('Term attendance'))).toBe('Term attendance 89.7%')
  })
})
