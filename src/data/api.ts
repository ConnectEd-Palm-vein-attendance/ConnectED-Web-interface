// Implements: FR-09, NFR-04, NFR-06
/*
 * The dashboard's only data entry point. Every page goes through these functions, so
 * swapping the synthetic dataset for the real CSG API (AppSync / curated facts) means
 * replacing this file's internals, not the pages.
 *
 * Access rules enforced here mirror the CSG resolver checks: tenant (school), role,
 * assigned class, and field minimisation. No biometric data exists anywhere in this app.
 *
 * Tenancy: staff accounts belong to one school and can only read that school. The Angaza
 * Center administrator works across the network and picks which school to look at.
 */
import { generateDataset, SCHOOL_DAYS, TERMS, weekday, weekOf } from './synthetic'
import { SCHOOLS } from './schools'
import { indexDataset, schoolData } from './store'
import { summariseSchool, type SchoolSummary } from './network'
import { evaluate, rate, rulesFor, type AbsenceRules, type Flag, type RulesBySchool } from './rules'
import { authEvents, recordAudit } from '../auth/auth'
import type { AttendanceRecord, AttendanceStatus, AuditEvent, CaptureMethod, Dataset, MinimisedStudent, Role, School, Student, Term } from './types'

export interface Session {
  role: Role
  /** the class a CLASS_TEACHER is assigned to */
  teacherClassId: string
  termId: string
  /** the school being viewed */
  schoolId: string
  /** the school the signed-in account belongs to */
  homeSchoolId: string
}

export const ROLE_LABEL: Record<Role, string> = {
  HEAD_TEACHER: 'Head teacher',
  CLASS_TEACHER: 'Class teacher',
  COUNSELLOR: 'Counsellor',
  ADMIN: 'Administrator',
}

export class AccessDenied extends Error {}

/** Records the refused request in the audit log (FR-10), then returns the error to throw. */
function deny(s: Session, target: string, message: string) {
  // A refusal belongs to the audit log of the school whose staff member made the request.
  recordAudit('ACCESS_DENIED', target, message, { role: s.role, schoolId: s.homeSchoolId })
  return new AccessDenied(message)
}
/** Field minimisation for counsellors: no consent or biometric-enrolment details (NFR-04). */
function minimiseStudent(st: Student): MinimisedStudent {
  const out: Partial<Student> = { ...st }
  delete out.consent
  delete out.palm_enrolled
  delete out.enrolled_at
  return out as MinimisedStudent
}
function allow(s: Session, roles: Role[], what: string) {
  if (!roles.includes(s.role)) throw deny(s, what, `${ROLE_LABEL[s.role]} can't view ${what}.`)
}
/** The Angaza administrator can open any school; everyone else only their own (tenant check). */
function school(s: Session) {
  if (s.role !== 'ADMIN' && s.schoolId !== s.homeSchoolId) throw deny(s, s.schoolId, 'Your account can only see your own school.')
  const d = schoolData(s.schoolId)
  if (!d) throw new Error('School not found.')
  return d
}
function visibleClassIds(s: Session, ds: Dataset) {
  return s.role === 'CLASS_TEACHER' ? [s.teacherClassId] : ds.classes.map((c) => c.class_id)
}
function allowClass(s: Session, ds: Dataset, classId: string) {
  if (!ds.classes.some((c) => c.class_id === classId)) throw new Error('Class not found.')
  if (!visibleClassIds(s, ds).includes(classId)) throw deny(s, classId, 'This class is not assigned to you.')
}
/** The term a request is about. Counsellors always get the current term: they work from the current risk list only. */
function termFor(s: Session): Term {
  const current = TERMS[TERMS.length - 1]
  if (s.role === 'COUNSELLOR') return current
  return TERMS.find((t) => t.term_id === s.termId) ?? current
}
function inTerm(r: AttendanceRecord, t: Term) {
  return r.date >= t.start && r.date <= t.end
}
/** still on the school roll at the end of the term (leavers keep their history but drop off lists) */
function onRoll(st: Student, t: Term) {
  return !st.left_on || st.left_on > t.end
}
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000
const sleep = () => new Promise((r) => setTimeout(r, 120)) // feel of a network call

export { weekOf }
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
/** Network-wide facts: the shared calendar and the list of schools. */
export function getMeta() {
  return {
    network: 'Angaza Center',
    terms: TERMS,
    schools: SCHOOLS.map(
      (x): School => ({
        school_id: x.school_id,
        name: x.name,
        county: x.county,
        country: x.country,
        town: x.town,
        lat: x.lat,
        lng: x.lng,
        level: x.level,
        gender: x.gender,
        location_confidence: x.location_confidence,
        pilot: x.pilot,
      }),
    ),
    asOf: (termId: string) => {
      const days = SCHOOL_DAYS[termId] ?? SCHOOL_DAYS[TERMS[TERMS.length - 1].term_id]
      return days[days.length - 1]
    },
  }
}

/** One school's reference data (no learner records). Throws AccessDenied outside the caller's tenant. */
export function getSchoolMeta(s: Pick<Session, 'role' | 'schoolId' | 'homeSchoolId'>) {
  const { ds } = school(s as Session)
  return { note: ds.generated_note, school: ds.school, classes: ds.classes, teachers: ds.teachers }
}

// ---------------------------------------------------------------- network map (Angaza administrator)
export interface NetworkState {
  rows: Map<string, SchoolSummary>
  done: boolean
}
let network: { key: string; state: NetworkState; worker: Worker | null; listeners: Set<(s: NetworkState) => void> } | null = null

function startNetwork(rules: RulesBySchool) {
  const key = JSON.stringify(rules)
  if (network?.key === key) return network
  network?.worker?.terminate()
  const job = { key, state: { rows: new Map(), done: false } as NetworkState, worker: null as Worker | null, listeners: new Set<(s: NetworkState) => void>() }
  network = job
  const publish = (summary: SchoolSummary | null, done = false) => {
    if (network !== job) return
    const rows = new Map(job.state.rows)
    if (summary) rows.set(summary.school_id, summary)
    job.state = { rows, done: done || job.state.done }
    job.listeners.forEach((l) => l(job.state))
  }
  if (typeof Worker !== 'undefined') {
    job.worker = new Worker(new URL('./network.worker.ts', import.meta.url), { type: 'module' })
    job.worker.onmessage = (e: MessageEvent<{ summary?: SchoolSummary; done?: boolean }>) => publish(e.data.summary ?? null, e.data.done)
    job.worker.postMessage({ rules })
  } else {
    // No worker support: build the schools one by one between frames.
    let i = 0
    const step = () => {
      if (network !== job) return
      if (i >= SCHOOLS.length) return publish(null, true)
      const spec = SCHOOLS[i++]
      publish(summariseSchool(indexDataset(generateDataset(spec)), rulesFor(rules, spec.school_id)))
      setTimeout(step, 0)
    }
    setTimeout(step, 0)
  }
  return job
}

/**
 * Summaries for every school in the network, delivered as they are computed (the first
 * call builds all schools in a background worker, a few seconds). Administrator only.
 * Returns an unsubscribe function.
 */
export function watchNetwork(s: Session, rules: RulesBySchool, onChange: (state: NetworkState) => void) {
  allow(s, ['ADMIN'], 'the network map')
  const job = startNetwork(rules)
  job.listeners.add(onChange)
  onChange(job.state)
  return () => {
    job.listeners.delete(onChange)
  }
}

// ---------------------------------------------------------------- early warning (FR-07, FR-08)
export async function listFlags(s: Session, rules: AbsenceRules): Promise<Flag[]> {
  const { ds, classById, historyFor } = school(s)
  await sleep()
  const t = termFor(s)
  const classes = new Set(visibleClassIds(s, ds))
  const flags: Flag[] = []
  for (const st of ds.students) {
    if (!classes.has(st.class_id) || !onRoll(st, t)) continue
    const f = evaluate(st, classById.get(st.class_id)!, historyFor(st.student_id, t), rules)
    if (f) flags.push(s.role === 'COUNSELLOR' ? { ...f, student: minimiseStudent(st) } : f)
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
  const { ds, classById, historyFor } = school(s)
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'the school overview')
  const flags = await listFlags(s, rules)
  const t = termFor(s)
  const classIds = visibleClassIds(s, ds)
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
  const learners = ds.students.filter((st) => classIds.includes(st.class_id) && onRoll(st, t))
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
  const { ds, classById, historyFor } = school(s)
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'class registers')
  allowClass(s, ds, classId)
  await sleep()
  const t = termFor(s)
  const allDays = ds.schoolDays[t.term_id]
  const days = weeks >= 99 ? allDays : allDays.slice(-weeks * 5)
  const daySet = new Set(days)
  const cls = classById.get(classId)!
  const learners = ds.students
    .filter((st) => st.class_id === classId && (!st.left_on || st.left_on > days[0]))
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
  const { ds, studentById, classById, historyFor } = school(s)
  const st = studentById.get(studentId)
  if (!st) throw new Error('Learner not found.')
  allowClass(s, ds, st.class_id)
  await sleep()
  const t = termFor(s)
  const cls = classById.get(st.class_id)!
  const h = historyFor(studentId, t)
  const flag = onRoll(st, t) ? evaluate(st, cls, h, rules) : null
  // Counsellors work from the approved risk list only (CSG role rules): they can open a
  // learner who is currently flagged, and see attendance status but not absence reasons,
  // capture method, device or consent details.
  const minimised = s.role === 'COUNSELLOR'
  if (minimised && !flag) throw deny(s, studentId, 'Counsellors can only open learners who are on the current risk list.')
  const history = h.map((r) => ({
    date: r.date,
    status: r.status,
    reason_code: minimised ? null : r.reason_code,
    time: r.captured_at ? r.captured_at.slice(11, 16) : null,
    method: minimised ? null : r.capture_method,
  }))
  const methods = minimised ? null : (countBy(h.map((r) => r.capture_method)) as Partial<Record<CaptureMethod, number>>)
  const otherTerms = ds.terms
    .filter((x) => x.term_id !== t.term_id)
    .map((x) => ({ name: x.name, rate: rate(historyFor(studentId, x)) }))
  // What happened on the term's last school day, from the register itself (not from the flag,
  // which is missing for learners who aren't flagged).
  const termDays = ds.schoolDays[t.term_id]
  const lastDay = termDays[termDays.length - 1]
  const lastRec = h[h.length - 1]
  let absentRun = 0
  for (let i = h.length - 1; i >= 0 && h[i].status === 'ABSENT'; i--) absentRun++
  const lastSchoolDay =
    lastRec && lastRec.date === lastDay
      ? { date: lastDay, marked: true as const, status: lastRec.status, absentRun }
      : { date: lastDay, marked: false as const, status: null, absentRun: 0 }
  return {
    student: minimised ? minimiseStudent(st) : st,
    leftOn: st.left_on,
    cls,
    term: t,
    termDays,
    lastSchoolDay,
    history,
    termRate: rate(h),
    classRate: rate(ds.records.filter((r) => r.class_id === st.class_id && inTerm(r, t))),
    absences: h.filter((r) => r.status === 'ABSENT').length,
    lates: h.filter((r) => r.status === 'LATE').length,
    flag,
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
  const { ds, studentById, classById } = school(s)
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
    /** first day of palm capture at this school; null when it is QR only (consent gate not passed) */
    palmGoLive: ds.palmGoLive,
    /** null when the school has no palm trials (QR only) */
    identification:
      ds.idTrials.length === 0
        ? null
        : {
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
  const { ds, classById } = school(s)
  allow(s, ['ADMIN'], 'enrolment and consent')
  await sleep()
  const current = ds.students.filter((x) => !x.left_on)
  const leavers = ds.students
    .filter((x) => x.left_on)
    .map((x) => ({ student: x, className: classById.get(x.class_id)!.name }))
  const byClass = ds.classes.map((c) => {
    const l = current.filter((st) => st.class_id === c.class_id)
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
  const action = current
    .filter((x) => x.consent === 'PENDING' || (x.consent === 'GRANTED' && !x.palm_enrolled))
    .map((x) => ({
      student: x,
      className: classById.get(x.class_id)!.name,
      need: x.consent === 'PENDING' ? 'Guardian consent not yet recorded' : 'Consent granted, palm not enrolled',
    }))
  return {
    total: current.length,
    palm: current.filter((x) => x.palm_enrolled).length,
    granted: current.filter((x) => x.consent === 'GRANTED').length,
    declined: current.filter((x) => x.consent === 'DECLINED').length,
    pending: current.filter((x) => x.consent === 'PENDING').length,
    palmGoLive: ds.palmGoLive,
    byClass,
    action,
    leavers,
  }
}

// ---------------------------------------------------------------- audit (FR-10)
export async function listAudit(s: Session) {
  const { ds } = school(s)
  allow(s, ['HEAD_TEACHER', 'ADMIN'], 'the audit log')
  await sleep()
  // Live events from this browser: rule changes, follow-ups and refusals carry the school
  // they belong to; sign-in events belong to the signed-in account's own school.
  const live = authEvents().filter((e) => (e.school_id ? e.school_id === s.schoolId : s.schoolId === s.homeSchoolId))
  // Head teachers see attendance, rule and follow-up changes; system plumbing and sign-in activity stay with admins.
  const headTeacherActions: AuditEvent['action'][] = ['ATTENDANCE_CORRECTED', 'THRESHOLD_CHANGED', 'FLAG_STATUS_CHANGED']
  const events = [...live, ...ds.audit].filter((e) => s.role === 'ADMIN' || headTeacherActions.includes(e.action))
  return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

// ---------------------------------------------------------------- term report
export async function getTermReport(s: Session, rules: AbsenceRules) {
  const { ds, classById, historyFor } = school(s)
  allow(s, ['HEAD_TEACHER', 'CLASS_TEACHER', 'ADMIN'], 'term reports')
  const flags = await listFlags(s, rules)
  const t = termFor(s)
  const classIds = visibleClassIds(s, ds)
  const learnerRows: {
    student: Student
    className: string
    days: number
    present: number
    late: number
    absent: number
    rate: number
    /** on the roll at the end of the selected term (not today) */
    onRoll: boolean
  }[] = []
  const classRows = classIds.map((id) => {
    const learners = ds.students.filter((st) => st.class_id === id)
    const onRollCount = learners.filter((st) => onRoll(st, t)).length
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
      if (onRoll(st, t) && rate(h) < 90) chronic++
      if (h.length === 0) continue
      learnerRows.push({ student: st, className: classById.get(id)!.name, days: h.length, present: p, late: l, absent: a, rate: rate(h), onRoll: onRoll(st, t) })
    }
    const days = present + late + absent
    return {
      class_id: id,
      name: classById.get(id)!.name,
      learners: onRollCount,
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
