/*
 * The dashboard's only data entry point. Every page goes through these functions, so
 * swapping the synthetic dataset for the real CSG API (AppSync / curated facts) means
 * replacing this file's internals, not the pages.
 *
 * Access rules enforced here mirror the CSG resolver checks: role, assigned class,
 * and field minimisation. No biometric data exists anywhere in this app.
 */
import { generateDataset, weekday } from './synthetic'
import { evaluate, rate, type AbsenceRules, type Flag } from './rules'
import type { AttendanceRecord, AttendanceStatus, CaptureMethod, Role, Student, Term } from './types'

const ds = generateDataset()

const studentById = new Map(ds.students.map((s) => [s.student_id, s]))
const classById = new Map(ds.classes.map((c) => [c.class_id, c]))
const byStudent = new Map<string, AttendanceRecord[]>()
for (const r of ds.records) {
  const list = byStudent.get(r.student_id)
  if (list) list.push(r)
  else byStudent.set(r.student_id, [r])
}

export interface Session {
  role: Role
  /** the class a CLASS_TEACHER is assigned to */
  teacherClassId: string
  termId: string
}

export const ROLE_LABEL: Record<Role, string> = {
  HEAD_TEACHER: 'Head teacher',
  CLASS_TEACHER: 'Class teacher',
  COUNSELLOR: 'Counsellor',
  ADMIN: 'Administrator',
}

export class AccessDenied extends Error {}

function allow(s: Session, roles: Role[], what: string) {
  if (!roles.includes(s.role)) throw new AccessDenied(`${ROLE_LABEL[s.role]} can't view ${what}.`)
}
function visibleClassIds(s: Session) {
  return s.role === 'CLASS_TEACHER' ? [s.teacherClassId] : ds.classes.map((c) => c.class_id)
}
function allowClass(s: Session, classId: string) {
  if (!visibleClassIds(s).includes(classId)) throw new AccessDenied('This class is not assigned to you.')
}
function termFor(s: Session): Term {
  return ds.terms.find((t) => t.term_id === s.termId) ?? ds.terms[ds.terms.length - 1]
}
function inTerm(r: AttendanceRecord, t: Term) {
  return r.date >= t.start && r.date <= t.end
}
function historyFor(studentId: string, t: Term) {
  return (byStudent.get(studentId) ?? []).filter((r) => inTerm(r, t))
}
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000
const sleep = () => new Promise((r) => setTimeout(r, 120)) // feel of a network call

/** Monday of the week a date falls in. */
export function weekOf(date: string) {
  const d = new Date(date + 'T00:00:00Z')
  const wd = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() - (wd - 1))
  return d.toISOString().slice(0, 10)
}
function quantile(sorted: number[], q: number) {
  if (sorted.length === 0) return NaN
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo)
}
function countBy<T extends string>(xs: (T | null)[]) {
  const out: Partial<Record<T, number>> = {}
  for (const x of xs) if (x) out[x] = (out[x] ?? 0) + 1
  return out
}

// ---------------------------------------------------------------- meta
export function getMeta() {
  return {
    note: ds.generated_note,
    school: ds.school,
    terms: ds.terms,
    classes: ds.classes,
    teachers: ds.teachers,
    asOf: (termId: string) => {
      const days = ds.schoolDays[termId]
      return days[days.length - 1]
    },
  }
}

// ---------------------------------------------------------------- early warning (FR-07, FR-08)
export async function listFlags(s: Session, rules: AbsenceRules): Promise<Flag[]> {
  await sleep()
  const t = termFor(s)
  const classes = new Set(visibleClassIds(s))
  const flags: Flag[] = []
  for (const st of ds.students) {
    if (!classes.has(st.class_id)) continue
    const f = evaluate(st, classById.get(st.class_id)!, historyFor(st.student_id, t), rules)
    if (f) flags.push(f)
  }
  return flags.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'HIGH' ? -1 : 1) ||
      b.trailingRun - a.trailingRun ||
      a.termRate - b.termRate,
  )
}

// ---------------------------------------------------------------- overview
export interface DayPoint {
  date: string
  rate: number
  present: number
  late: number
  absent: number
}
function dailySeries(records: AttendanceRecord[]): DayPoint[] {
  const by = new Map<string, DayPoint>()
  for (const r of records) {
    let p = by.get(r.date)
    if (!p) by.set(r.date, (p = { date: r.date, rate: 0, present: 0, late: 0, absent: 0 }))
    if (r.status === 'PRESENT') p.present++
    else if (r.status === 'LATE') p.late++
    else p.absent++
  }
  return [...by.values()]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((p) => ({ ...p, rate: ((p.present + p.late) / (p.present + p.late + p.absent)) * 100 }))
}

export async function getOverview(s: Session, rules: AbsenceRules) {
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'the school overview')
  const flags = await listFlags(s, rules)
  const t = termFor(s)
  const classIds = visibleClassIds(s)
  const recs = ds.records.filter((r) => inTerm(r, t) && classIds.includes(r.class_id))
  const daily = dailySeries(recs)
  const today = daily[daily.length - 1]
  const prevTerm = ds.terms[ds.terms.findIndex((x) => x.term_id === t.term_id) - 1]
  const prevRate = prevTerm
    ? rate(ds.records.filter((r) => inTerm(r, prevTerm) && classIds.includes(r.class_id)))
    : null

  const byClass = classIds.map((id) => {
    const cr = recs.filter((r) => r.class_id === id)
    return {
      class_id: id,
      name: classById.get(id)!.name,
      rate: rate(cr),
      todayRate: rate(cr.filter((r) => r.date === today.date)),
      flagged: flags.filter((f) => f.student.class_id === id).length,
    }
  })

  const names = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  const weekdays = [1, 2, 3, 4, 5].map((wd) => {
    const w = recs.filter((r) => weekday(r.date) === wd)
    return { day: names[wd], absenceRate: 100 - rate(w) }
  })

  const reasons = countBy(recs.filter((r) => r.status === 'ABSENT').map((r) => r.reason_code))
  const learners = ds.students.filter((st) => classIds.includes(st.class_id))
  const chronic = learners.filter((st) => rate(historyFor(st.student_id, t)) < 90).length

  return {
    asOf: today.date,
    term: t,
    learners: learners.length,
    today,
    termRate: rate(recs),
    prevRate,
    prevTermName: prevTerm?.name ?? null,
    flagged: flags.length,
    highFlags: flags.filter((f) => f.severity === 'HIGH').length,
    chronic,
    daily,
    byClass,
    weekdays,
    reasons,
  }
}

// ---------------------------------------------------------------- class register
export async function getClassRegister(s: Session, classId: string, weeks: number) {
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'class registers')
  allowClass(s, classId)
  await sleep()
  const t = termFor(s)
  const allDays = ds.schoolDays[t.term_id]
  const days = weeks >= 99 ? allDays : allDays.slice(-weeks * 5)
  const daySet = new Set(days)
  const cls = classById.get(classId)!
  const learners = ds.students
    .filter((st) => st.class_id === classId)
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))
  const rows = learners.map((st) => {
    const h = historyFor(st.student_id, t)
    const cells: Record<string, AttendanceStatus> = {}
    for (const r of h) if (daySet.has(r.date)) cells[r.date] = r.status
    return {
      student: st,
      cells,
      termRate: rate(h),
      absences: h.filter((r) => r.status === 'ABSENT').length,
      lates: h.filter((r) => r.status === 'LATE').length,
    }
  })
  const termRecs = ds.records.filter((r) => inTerm(r, t))
  const weeksList = [...new Set(allDays.map(weekOf))]
  const weekly = weeksList.map((w) => {
    const inWeek = (r: AttendanceRecord) => weekOf(r.date) === w
    return {
      week: w,
      classRate: rate(termRecs.filter((r) => r.class_id === classId && inWeek(r))),
      schoolRate: rate(termRecs.filter(inWeek)),
    }
  })
  const teacher = ds.teachers.find((x) => x.teacher_id === cls.teacher_id)!
  return { cls, teacher, days, rows, weekly, termRate: rate(termRecs.filter((r) => r.class_id === classId)) }
}

// ---------------------------------------------------------------- learner profile
export async function getLearner(s: Session, studentId: string, rules: AbsenceRules) {
  const st = studentById.get(studentId)
  if (!st) throw new Error('Learner not found.')
  allowClass(s, st.class_id)
  await sleep()
  const t = termFor(s)
  const cls = classById.get(st.class_id)!
  const h = historyFor(studentId, t)
  // Counsellors get the minimum: status history and flags, no capture or device fields.
  const minimised = s.role === 'COUNSELLOR'
  const history = h.map((r) => ({
    date: r.date,
    status: r.status,
    reason_code: r.reason_code,
    time: r.captured_at ? r.captured_at.slice(11, 16) : null,
    method: minimised ? null : r.capture_method,
  }))
  const methods = minimised ? null : (countBy(h.map((r) => r.capture_method)) as Partial<Record<CaptureMethod, number>>)
  const otherTerms = ds.terms
    .filter((x) => x.term_id !== t.term_id)
    .map((x) => ({ name: x.name, rate: rate(historyFor(studentId, x)) }))
  return {
    student: minimised ? { ...st, consent: undefined, palm_enrolled: undefined, enrolled_at: undefined } : st,
    cls,
    term: t,
    termDays: ds.schoolDays[t.term_id],
    history,
    termRate: rate(h),
    classRate: rate(ds.records.filter((r) => r.class_id === st.class_id && inTerm(r, t))),
    absences: h.filter((r) => r.status === 'ABSENT').length,
    lates: h.filter((r) => r.status === 'LATE').length,
    flag: evaluate(st, cls, h, rules),
    methods,
    otherTerms,
    minimised,
  }
}

// ---------------------------------------------------------------- capture & sync quality (research)
export const LATENCY_BINS = [
  { label: '< 1 min', max: 1 },
  { label: '1–15 min', max: 15 },
  { label: '15–60 min', max: 60 },
  { label: '1–4 h', max: 240 },
  { label: '4–12 h', max: 720 },
  { label: '12–24 h', max: 1440 },
  { label: '> 24 h', max: Infinity },
]

export async function getCaptureQuality(s: Session) {
  allow(s, ['ADMIN'], 'capture and sync diagnostics')
  await sleep()
  const t = termFor(s)
  const recs = ds.records.filter((r) => inTerm(r, t))
  const latencies = recs.map((r) => minutes(r.captured_at ?? r.marked_at, r.synced_at)).sort((a, b) => a - b)
  const bins = LATENCY_BINS.map((b, i) => {
    const lo = i === 0 ? -Infinity : LATENCY_BINS[i - 1].max
    const n = latencies.filter((m) => m >= lo && m < b.max).length
    return { label: b.label, count: n, share: (n / latencies.length) * 100 }
  })

  const weeks = [...new Set(ds.schoolDays[t.term_id].map(weekOf))]
  const weekly = weeks.map((w) => {
    const wr = recs.filter((r) => weekOf(r.date) === w)
    const lat = wr.map((r) => minutes(r.captured_at ?? r.marked_at, r.synced_at)).sort((a, b) => a - b)
    const attended = wr.filter((r) => r.capture_method)
    const m = countBy(attended.map((r) => r.capture_method))
    const n = attended.length || 1
    return {
      week: w,
      medianMin: quantile(lat, 0.5),
      p95Min: quantile(lat, 0.95),
      within15: (lat.filter((m) => m <= 15).length / (lat.length || 1)) * 100,
      palm: ((m.PALM_VEIN ?? 0) / n) * 100,
      qr: ((m.QR ?? 0) / n) * 100,
      manual: ((m.AUTHORISED_MANUAL ?? 0) / n) * 100,
    }
  })

  // NFR-01: queued records committed within 60 s of the phone regaining signal.
  const logs = ds.syncLog.filter((l) => l.date >= t.start && l.date <= t.end)
  const windowByDevDay = new Map(logs.map((l) => [`${l.device_id}|${l.date}`, l.window_opened_at]))
  let queued = 0
  let within60 = 0
  for (const r of recs) {
    const w = windowByDevDay.get(`${r.capture_device_id}|${r.date}`)
    if (!w) continue
    queued++
    if ((Date.parse(r.synced_at) - Date.parse(w)) / 1000 <= 60) within60++
  }

  const devices = ds.devices.map((d) => {
    const dr = recs.filter((r) => r.capture_device_id === d.device_id && r.capture_method)
    const fb = (xs: AttendanceRecord[]) =>
      xs.length ? (xs.filter((r) => r.capture_method !== 'PALM_VEIN').length / xs.length) * 100 : NaN
    // Fallback among learners who *could* have used palm (enrolled before that day).
    const eligible = dr.filter((r) => {
      const st = studentById.get(r.student_id)!
      return st.palm_enrolled && st.enrolled_at !== null && st.enrolled_at <= r.date
    })
    const lastDays = new Set(ds.schoolDays[t.term_id].slice(-10))
    const dl = logs.filter((l) => l.device_id === d.device_id)
    return {
      ...d,
      className: classById.get(d.class_id)!.name,
      fallbackRate: fb(eligible),
      fallbackRecent: fb(eligible.filter((r) => lastDays.has(r.date))),
      onlineShare: (dl.filter((l) => !l.window_opened_at).length / dl.length) * 100,
      duplicates: dl.reduce((a, l) => a + l.duplicates_rejected, 0),
      failedAttempts: dl.reduce((a, l) => a + l.failed_attempts, 0),
      lastSync: dl[dl.length - 1]?.last_sync_at ?? null,
    }
  })

  // MR-Model-Validation: FAR / FRR from the offline trial set.
  const genuine = ds.idTrials.filter((x) => x.kind === 'GENUINE')
  const impostor = ds.idTrials.filter((x) => x.kind === 'IMPOSTOR')
  const at = (th: number) => ({
    threshold: th,
    far: (impostor.filter((x) => x.score >= th).length / impostor.length) * 100,
    frr: (genuine.filter((x) => x.score < th).length / genuine.length) * 100,
  })
  const curve: ReturnType<typeof at>[] = []
  for (let th = 400; th <= 950; th += 10) curve.push(at(th))
  const op = at(650)
  const correct = genuine.filter((x) => x.score >= 650).length + impostor.filter((x) => x.score < 650).length

  return {
    term: t,
    records: recs.length,
    latency: {
      median: quantile(latencies, 0.5),
      p95: quantile(latencies, 0.95),
      max: latencies[latencies.length - 1],
      bins,
    },
    nfr01: { queued, within60, share: queued ? (within60 / queued) * 100 : NaN },
    sync: {
      accepted: logs.reduce((a, l) => a + l.records_accepted, 0),
      duplicates: logs.reduce((a, l) => a + l.duplicates_rejected, 0),
      failedAttempts: logs.reduce((a, l) => a + l.failed_attempts, 0),
      lost: 0,
    },
    weekly,
    devices,
    identification: {
      threshold: 650,
      far: op.far,
      frr: op.frr,
      accuracy: (correct / ds.idTrials.length) * 100,
      genuine: genuine.length,
      impostor: impostor.length,
      curve,
    },
  }
}

// ---------------------------------------------------------------- enrolment & consent (NFR-04)
export async function getEnrolment(s: Session) {
  allow(s, ['ADMIN'], 'enrolment and consent')
  await sleep()
  const byClass = ds.classes.map((c) => {
    const l = ds.students.filter((st) => st.class_id === c.class_id)
    return {
      class_id: c.class_id,
      name: c.name,
      total: l.length,
      palm: l.filter((x) => x.palm_enrolled).length,
      grantedNotEnrolled: l.filter((x) => x.consent === 'GRANTED' && !x.palm_enrolled).length,
      declined: l.filter((x) => x.consent === 'DECLINED').length,
      pending: l.filter((x) => x.consent === 'PENDING').length,
    }
  })
  const action = ds.students
    .filter((x) => x.consent === 'PENDING' || (x.consent === 'GRANTED' && !x.palm_enrolled))
    .map((x) => ({
      student: x,
      className: classById.get(x.class_id)!.name,
      need: x.consent === 'PENDING' ? 'Guardian consent not yet recorded' : 'Consent granted, palm not enrolled',
    }))
  const total = ds.students.length
  return {
    total,
    palm: ds.students.filter((x) => x.palm_enrolled).length,
    granted: ds.students.filter((x) => x.consent === 'GRANTED').length,
    declined: ds.students.filter((x) => x.consent === 'DECLINED').length,
    pending: ds.students.filter((x) => x.consent === 'PENDING').length,
    byClass,
    action,
  }
}

// ---------------------------------------------------------------- audit (FR-10)
export async function listAudit(s: Session) {
  allow(s, ['HEAD_TEACHER', 'ADMIN'], 'the audit log')
  await sleep()
  // Head teachers see attendance and rule changes; system plumbing stays with admins.
  return s.role === 'ADMIN'
    ? ds.audit
    : ds.audit.filter((e) => e.action === 'ATTENDANCE_CORRECTED' || e.action === 'THRESHOLD_CHANGED')
}

// ---------------------------------------------------------------- term report
export async function getTermReport(s: Session, rules: AbsenceRules) {
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'term reports')
  const flags = await listFlags(s, rules)
  const t = termFor(s)
  const classIds = visibleClassIds(s)
  const learnerRows: {
    student: Student
    className: string
    days: number
    present: number
    late: number
    absent: number
    rate: number
  }[] = []
  const classRows = classIds.map((id) => {
    const learners = ds.students.filter((st) => st.class_id === id)
    let present = 0
    let late = 0
    let absent = 0
    let chronic = 0
    for (const st of learners) {
      const h = historyFor(st.student_id, t)
      const p = h.filter((r) => r.status === 'PRESENT').length
      const l = h.filter((r) => r.status === 'LATE').length
      const a = h.filter((r) => r.status === 'ABSENT').length
      present += p
      late += l
      absent += a
      if (rate(h) < 90) chronic++
      learnerRows.push({ student: st, className: classById.get(id)!.name, days: h.length, present: p, late: l, absent: a, rate: rate(h) })
    }
    const days = present + late + absent
    return {
      class_id: id,
      name: classById.get(id)!.name,
      learners: learners.length,
      learnerDays: days,
      present,
      late,
      absent,
      rate: ((present + late) / days) * 100,
      chronic,
      flagged: flags.filter((f) => f.student.class_id === id).length,
    }
  })
  return { term: t, schoolDays: ds.schoolDays[t.term_id].length, classRows, learnerRows }
}
