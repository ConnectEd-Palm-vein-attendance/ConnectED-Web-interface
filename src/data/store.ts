// Implements: NFR-06
/*
 * One synthetic dataset per school, built on first use and kept in a small cache. A school
 * takes roughly 50–150 ms to generate and holds tens of thousands of records, so the
 * dashboard keeps only the few schools someone has open, not the whole network.
 */
import { generateDataset } from './synthetic'
import { schoolSpec } from './schools'
import type { AttendanceRecord, Dataset, SchoolClass, Student, Term } from './types'

export interface SchoolData {
  ds: Dataset
  studentById: Map<string, Student>
  classById: Map<string, SchoolClass>
  /** a learner's records inside one term */
  historyFor: (studentId: string, t: Term) => AttendanceRecord[]
}

export function indexDataset(ds: Dataset): SchoolData {
  const byStudent = new Map<string, AttendanceRecord[]>()
  for (const r of ds.records) {
    const list = byStudent.get(r.student_id)
    if (list) list.push(r)
    else byStudent.set(r.student_id, [r])
  }
  return {
    ds,
    studentById: new Map(ds.students.map((s) => [s.student_id, s])),
    classById: new Map(ds.classes.map((c) => [c.class_id, c])),
    historyFor: (id, t) => (byStudent.get(id) ?? []).filter((r) => r.date >= t.start && r.date <= t.end),
  }
}

const KEEP = 4
const cache = new Map<string, SchoolData>()

/** The school's data, or undefined if no such school exists. */
export function schoolData(schoolId: string): SchoolData | undefined {
  const hit = cache.get(schoolId)
  if (hit) {
    // move to the back: most recently used
    cache.delete(schoolId)
    cache.set(schoolId, hit)
    return hit
  }
  const spec = schoolSpec(schoolId)
  if (!spec) return undefined
  const data = indexDataset(generateDataset(spec))
  cache.set(schoolId, data)
  while (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  return data
}
