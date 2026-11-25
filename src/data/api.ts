/*
 * The dashboard's only data entry point. Every page goes through these functions, so
 * swapping the synthetic dataset for the real CSG API (AppSync / curated facts) means
 * replacing this file's internals, not the pages.
 *
 * Access rules enforced here mirror the CSG resolver checks: role, assigned class,
 * and field minimisation. No biometric data exists anywhere in this app.
 */
import { generateDataset, generateNetworkDataset, weekday } from './synthetic'
import { SCHOOLS, registerSchool, schoolById } from './schools'
import { buildNetwork, describe, placeOf, type Figures, type Hierarchy, type Network } from './network'
import { evaluate, rate, type AbsenceRules, type Flag } from './rules'
import { ROLE_LABEL, rolesFor } from './roles'
import type { AttendanceRecord, AttendanceStatus, CaptureMethod, Dataset, Role, Student, Term } from './types'

/** Everything the data layer needs for one school; built on first use and cached. */
interface SchoolCtx {
  ds: Dataset
  studentById: Map<string, Student>
  classById: Map<string, Dataset['classes'][number]>
  byStudent: Map<string, AttendanceRecord[]>
}
const ctxCache = new Map<string, SchoolCtx>()
/** schools that exist on the map as summary figures only: the figures their register is generated to match */
const networkSpecs = new Map<string, { learners: number; attendance: number; termId: string }>()
function ctx(s: { schoolId: string; userSchoolId?: string | null }): SchoolCtx {
  // Everyone except a system administrator is confined to their own school.
  if (s.userSchoolId && s.userSchoolId !== s.schoolId) throw new AccessDenied("This isn't your school.")
  let c = ctxCache.get(s.schoolId)
  if (!c) {
    const school = schoolById(s.schoolId)
    if (!school) throw new AccessDenied('Unknown school.')
    const spec = networkSpecs.get(s.schoolId)
    const ds = spec ? generateNetworkDataset(school, spec) : generateDataset(school)
    const byStudent = new Map<string, AttendanceRecord[]>()
    for (const r of ds.records) {
      const list = byStudent.get(r.student_id)
      if (list) list.push(r)
      else byStudent.set(r.student_id, [r])
    }
    c = {
      ds,
      studentById: new Map(ds.students.map((st) => [st.student_id, st])),
      classById: new Map(ds.classes.map((cl) => [cl.class_id, cl])),
      byStudent,
    }
    ctxCache.set(s.schoolId, c)
  }
  return c
}

export interface Session {
  role: Role
  /** the school being viewed: the user's own school, or the one a system administrator picked */
  schoolId: string
  /** the school the signed-in user belongs to; null for platform-wide system administrators */
  userSchoolId: string | null
  /** the class a CLASS_TEACHER is assigned to */
  teacherClassId: string
  termId: string
}

export { ROLE_LABEL }

export class AccessDenied extends Error {}


function allow(s: Session, roles: Role[], what: string) {
  if (!roles.includes(s.role)) throw new AccessDenied(`${ROLE_LABEL[s.role]} can't view ${what}.`)
}
function visibleClassIds(s: Session) {
  return s.role === 'CLASS_TEACHER' ? [s.teacherClassId] : ctx(s).ds.classes.map((c) => c.class_id)
}
function allowClass(s: Session, classId: string) {
  if (!visibleClassIds(s).includes(classId)) throw new AccessDenied('This class is not assigned to you.')
}
function termFor(s: Session): Term {
  const { ds } = ctx(s)
  return ds.terms.find((t) => t.term_id === s.termId) ?? ds.terms[ds.terms.length - 1]
}
function inTerm(r: AttendanceRecord, t: Term) {
  return r.date >= t.start && r.date <= t.end
}
function historyFor(s: Session, studentId: string, t: Term) {
  return (ctx(s).byStudent.get(studentId) ?? []).filter((r) => inTerm(r, t))
}
/** Counsellors never receive consent or palm-enrolment fields, wherever a Student is embedded. */
function minimiseStudent<T extends Student>(s: Session, st: T): T {
  return s.role === 'COUNSELLOR' ? { ...st, consent: undefined, palm_enrolled: undefined, enrolled_at: undefined } : st
}
function minimiseFlag(s: Session, f: Flag): Flag {
  return { ...f, student: minimiseStudent(s, f.student) }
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
export function getMeta(schoolId: string = SCHOOLS[0].school_id) {
  const { ds } = ctx({ schoolId })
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
  return flagsSync(s, rules)
}
function flagsSync(s: Session, rules: AbsenceRules): Flag[] {
  const { ds, classById } = ctx(s)
  const t = termFor(s)
  const classes = new Set(visibleClassIds(s))
  const flags: Flag[] = []
  for (const st of ds.students) {
    if (!classes.has(st.class_id)) continue
    const f = evaluate(st, classById.get(st.class_id)!, historyFor(s, st.student_id, t), rules)
    if (f) flags.push(minimiseFlag(s, f))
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
  const { ds, classById } = ctx(s)
  allow(s, rolesFor('overview'), 'the school overview')
  const flags = await listFlags(s, rules)
  const t = termFor(s)
  const classIds = visibleClassIds(s)
  const recs = ds.records.filter((r) => inTerm(r, t) && classIds.includes(r.class_id))
  const daily = dailySeries(recs)
  // A term with no records yet (e.g. a future term) has no "today"; show an empty day.
  const today = daily[daily.length - 1] ?? { date: t.start, rate: NaN, present: 0, late: 0, absent: 0 }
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
  const chronic = learners.filter((st) => rate(historyFor(s, st.student_id, t)) < 90).length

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

// ---------------------------------------------------------------- all schools (system administrators)
export async function listSchools(s: Session, rules: AbsenceRules) {
  allow(s, rolesFor('schools'), 'the all-schools view')
  const rows = await Promise.all(
    SCHOOLS.map(async (school) => {
      const sc: Session = { ...s, schoolId: school.school_id }
      const o = await getOverview(sc, rules)
      const { ds } = ctx(sc)
      return {
        school,
        learners: o.learners,
        termRate: o.termRate,
        prevRate: o.prevRate,
        flagged: o.flagged,
        highFlags: o.highFlags,
        chronic: o.chronic,
        palmShare: (ds.students.filter((x) => x.palm_enrolled).length / ds.students.length) * 100,
      }
    }),
  )
  return { term: termFor(s), rows }
}

// ---------------------------------------------------------------- national map (system administrators)
/** True dashboard figures for an onboarded school, in the shape the map's roll-ups use. */
function realFigures(s: Session, schoolId: string, rules: AbsenceRules): Figures {
  const sc: Session = { ...s, schoolId }
  const { ds } = ctx(sc)
  const t = termFor(sc)
  const flags = flagsSync(sc, rules)
  const prevTerm = ds.terms[ds.terms.findIndex((x) => x.term_id === t.term_id) - 1]
  return {
    learners: ds.students.length,
    attendance: rate(ds.records.filter((r) => inTerm(r, t))),
    prevAttendance: prevTerm ? rate(ds.records.filter((r) => inTerm(r, prevTerm))) : null,
    flagged: flags.length,
    highFlags: flags.filter((f) => f.severity === 'HIGH').length,
    chronic: ds.students.filter((st) => rate(historyFor(sc, st.student_id, t)) < 90).length,
    palmEnrolled: ds.students.filter((x) => x.palm_enrolled).length,
  }
}

let hierarchyPromise: Promise<Hierarchy> | null = null
const networkCache = new Map<string, Network>()

async function networkFor(s: Session, rules: AbsenceRules): Promise<Network> {
  hierarchyPromise ??= fetch(new URL('../assets/geo/hierarchy.json', import.meta.url).href).then((r) => r.json() as Promise<Hierarchy>)
  const hierarchy = await hierarchyPromise
  const key = `${s.termId}|${JSON.stringify(rules)}`
  let net = networkCache.get(key)
  if (!net) {
    net = buildNetwork(hierarchy, s.termId, SCHOOLS, (id) => realFigures(s, id, rules))
    networkCache.set(key, net)
  }
  return net
}

export async function getMapArea(s: Session, rules: AbsenceRules, areaId: string | null) {
  allow(s, rolesFor('map'), 'the national map')
  return describe(await networkFor(s, rules), areaId)
}

// ---------------------------------------------------------------- one school, opened from the map
export interface DrillOpts {
  termId: string
  from?: string | null
  to?: string | null
  classId?: string | null
}
interface Tally {
  present: number
  late: number
  absent: number
}
const tally = (): Tally => ({ present: 0, late: 0, absent: 0 })
const bump = (t: Tally, st: AttendanceStatus) => {
  if (st === 'PRESENT') t.present++
  else if (st === 'LATE') t.late++
  else t.absent++
}
const tallyRate = (t: Tally) => {
  const n = t.present + t.late + t.absent
  return n ? ((t.present + t.late) / n) * 100 : NaN
}

/**
 * Everything the map's school view shows: the school's classes and teachers, its numbers for
 * any day or span of days in a term, and (with a class chosen) that class's learners.
 * Schools that exist on the map as summary figures get a full register built to match them.
 */
export async function getSchoolDrill(s: Session, rules: AbsenceRules, netId: string, o: DrillOpts) {
  allow(s, rolesFor('map'), 'school detail on the map')
  const net = await networkFor(s, rules)
  const ns = net.schools.get(netId)
  if (!ns) throw new Error('School not found.')
  const place = placeOf(net, ns)
  let dsId: string
  if (ns.detailed && ns.school_id) dsId = ns.school_id
  else {
    dsId = ns.id
    if (!schoolById(dsId)) registerSchool({ school_id: dsId, name: ns.name, county: place[0]?.name ?? '', constituency: place[1]?.name, ward: place[2]?.name })
    if (!networkSpecs.has(dsId)) networkSpecs.set(dsId, { learners: ns.learners, attendance: ns.attendance, termId: s.termId })
  }
  await sleep() // lets the loading state paint before the register is built
  const sc: Session = { ...s, schoolId: dsId, termId: o.termId }
  const { ds, byStudent } = ctx(sc)
  const term = ds.terms.find((x) => x.term_id === o.termId) ?? ds.terms[ds.terms.length - 1]
  const days = ds.schoolDays[term.term_id]
  const snap = (d?: string | null) => (d ? (days.filter((x) => x <= d).pop() ?? days[0]) : null)
  const to = snap(o.to) ?? days[days.length - 1]
  let from = snap(o.from) ?? to
  if (from > to) from = to

  const classId = o.classId && ds.classes.some((c) => c.class_id === o.classId) ? o.classId : null
  const inRange = (d: string) => d >= from && d <= to
  const whole = tally()
  const perClass = new Map<string, Tally>()
  const perClassTerm = new Map<string, Tally>()
  const perDay = new Map<string, Tally>()
  const perStudent = new Map<string, Tally>()
  const get = (m: Map<string, Tally>, k: string) => {
    let t = m.get(k)
    if (!t) m.set(k, (t = tally()))
    return t
  }
  for (const r of ds.records) {
    if (!inTerm(r, term)) continue
    bump(get(perClassTerm, r.class_id), r.status)
    if (!classId || r.class_id === classId) bump(get(perDay, r.date), r.status)
    if (inRange(r.date)) {
      bump(whole, r.status)
      bump(get(perClass, r.class_id), r.status)
      if (r.class_id === classId) bump(get(perStudent, r.student_id), r.status)
    }
  }

  const flags = flagsSync(sc, rules)
  const flaggedIds = new Set(flags.map((f) => f.student.student_id))
  const learnersIn = (cid: string) => ds.students.filter((x) => x.class_id === cid).length
  const classes = ds.classes.map((c) => {
    const t = perClass.get(c.class_id) ?? tally()
    return {
      cls: c,
      teacher: ds.teachers.find((x) => x.teacher_id === c.teacher_id)!,
      learners: learnersIn(c.class_id),
      ...t,
      rate: tallyRate(t),
      termRate: tallyRate(perClassTerm.get(c.class_id) ?? tally()),
      flagged: flags.filter((f) => f.student.class_id === c.class_id).length,
    }
  })

  const detail = classId
    ? {
        cls: ds.classes.find((c) => c.class_id === classId)!,
        teacher: classes.find((c) => c.cls.class_id === classId)!.teacher,
        singleDay: from === to,
        rows: ds.students
          .filter((x) => x.class_id === classId)
          .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))
          .map((st) => {
            const t = perStudent.get(st.student_id) ?? tally()
            const hist = (byStudent.get(st.student_id) ?? []).filter((r) => inTerm(r, term))
            const cells: Record<string, AttendanceStatus> = {}
            for (const r of hist) cells[r.date] = r.status
            return { student: st, ...t, rate: tallyRate(t), termRate: rate(hist), cells, flagged: flaggedIds.has(st.student_id) }
          }),
      }
    : null

  return {
    school: { name: ns.name, detailed: ns.detailed, dashboardId: ns.detailed ? ns.school_id : undefined, place },
    terms: ds.terms,
    term,
    days,
    from,
    to,
    totals: { ...whole, rate: tallyRate(whole), learners: ds.students.length, flagged: flags.length, highFlags: flags.filter((f) => f.severity === 'HIGH').length },
    daily: days.map((d) => ({ date: d, rate: tallyRate(perDay.get(d) ?? tally()) })),
    classes,
    teachers: ds.teachers.filter((t) => t.teacher_id !== 'TCH-AD').map((t) => ({ teacher: t, cls: ds.classes.find((c) => c.teacher_id === t.teacher_id) ?? null })),
    detail,
  }
}

// ---------------------------------------------------------------- class register
export async function getClassRegister(s: Session, classId: string, weeks: number) {
  const { ds, classById } = ctx(s)
  allow(s, rolesFor('classes'), 'class registers')
  allowClass(s, classId)
  await sleep()
  const t = termFor(s)
  const allDays = ds.schoolDays[t.term_id]
  const days = weeks >= 99 ? allDays : allDays.slice(-weeks * 5)
  const daySet = new Set(days)
  const cls = classById.get(classId)
  if (!cls) throw new Error('There is no sample data for your class. Its register appears once it syncs.')
  const learners = ds.students
    .filter((st) => st.class_id === classId)
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))
  const rows = learners.map((st) => {
    const h = historyFor(s, st.student_id, t)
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
  // class teachers see their class on its own, without the school-wide figures
  const compareSchool = s.role !== 'CLASS_TEACHER'
  const weekly = weeksList.map((w) => {
    const inWeek = (r: AttendanceRecord) => weekOf(r.date) === w
    return {
      week: w,
      classRate: rate(termRecs.filter((r) => r.class_id === classId && inWeek(r))),
      schoolRate: compareSchool ? rate(termRecs.filter(inWeek)) : null,
    }
  })
  const teacher = ds.teachers.find((x) => x.teacher_id === cls.teacher_id)!
  return { cls, teacher, days, rows, weekly, compareSchool, termRate: rate(termRecs.filter((r) => r.class_id === classId)) }
}

// ---------------------------------------------------------------- learner profile
export async function getLearner(s: Session, studentId: string, rules: AbsenceRules) {
  const { ds, studentById, classById } = ctx(s)
  const st = studentById.get(studentId)
  if (!st) throw new Error('Learner not found.')
  allowClass(s, st.class_id)
  await sleep()
  const t = termFor(s)
  const cls = classById.get(st.class_id)!
  const h = historyFor(s, studentId, t)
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
    .map((x) => ({ name: x.name, rate: rate(historyFor(s, studentId, x)) }))
  return {
    student: minimiseStudent(s, st),
    cls,
    term: t,
    termDays: ds.schoolDays[t.term_id],
    history,
    termRate: rate(h),
    classRate: rate(ds.records.filter((r) => r.class_id === st.class_id && inTerm(r, t))),
    absences: h.filter((r) => r.status === 'ABSENT').length,
    lates: h.filter((r) => r.status === 'LATE').length,
    flag: (() => {
      const f = evaluate(st, cls, h, rules)
      return f && minimiseFlag(s, f)
    })(),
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
  const { ds, studentById, classById } = ctx(s)
  allow(s, rolesFor('capture'), 'capture and sync diagnostics')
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
  }
}

// ---------------------------------------------------------------- identification tests (platform-wide)
/** Model validation describes the matcher, not one school, so it pools every school's trials. */
export async function getIdentification(s: Session) {
  allow(s, rolesFor('identification'), 'identification test results')
  await sleep()
  const trials = SCHOOLS.flatMap((sc) => ctx({ schoolId: sc.school_id }).ds.idTrials)
  const genuine = trials.filter((x) => x.kind === 'GENUINE')
  const impostor = trials.filter((x) => x.kind === 'IMPOSTOR')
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
    threshold: 650,
    far: op.far,
    frr: op.frr,
    accuracy: (correct / trials.length) * 100,
    genuine: genuine.length,
    impostor: impostor.length,
    curve,
    schools: SCHOOLS.length,
  }
}

// ---------------------------------------------------------------- enrolment & consent (NFR-04)
export async function getEnrolment(s: Session) {
  const { ds, classById } = ctx(s)
  allow(s, rolesFor('enrolment'), 'enrolment and consent')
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
  const { ds } = ctx(s)
  allow(s, rolesFor('audit'), 'the audit log')
  await sleep()
  // Head teachers see attendance and rule changes; system plumbing stays with admins.
  return s.role !== 'HEAD_TEACHER'
    ? ds.audit
    : ds.audit.filter((e) => e.action === 'ATTENDANCE_CORRECTED' || e.action === 'THRESHOLD_CHANGED')
}

// ---------------------------------------------------------------- term report
export async function getTermReport(s: Session, rules: AbsenceRules) {
  const { ds, classById } = ctx(s)
  allow(s, rolesFor('reports'), 'term reports')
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
      const h = historyFor(s, st.student_id, t)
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
