import type {
  AttendanceRecord,
  AttendanceStatus,
  AuditEvent,
  CaptureMethod,
  ConsentStatus,
  Dataset,
  School,
  Device,
  IdTrial,
  ReasonCode,
  SchoolClass,
  Student,
  SyncLogDay,
  Teacher,
  Term,
} from './types'

/*
 * Synthetic school for building the dashboard before real data exists.
 * Deterministic (seeded), so every reload shows the same learners and numbers.
 * Nothing here is a real learner, teacher or school. The patterns (Monday/Friday
 * absence, rainy-season weeks, illness streaks, a scanner that degrades mid-term,
 * phones that only sync once they reach signal) are there so every page has
 * something realistic to show; the magnitudes are invented.
 */

// ---------- seeded randomness ----------
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// reseeded per school at the start of generateDataset, so each school is deterministic
let rand = mulberry32(20261030)
const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1))
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]
const chance = (p: number) => rand() < p
function normal(mean: number, sd: number) {
  const u = Math.max(rand(), 1e-9)
  const v = rand()
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
const hex = (n: number) =>
  Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('')

// ---------- time helpers (school runs on EAT, UTC+3) ----------
const EAT_MS = 3 * 3600_000
/** ms since epoch for a local EAT wall-clock time on a date */
export function eatMs(date: string, hour: number, minute = 0, second = 0) {
  return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hour, minute, second) - EAT_MS
}
export function toEatIso(ms: number) {
  return new Date(ms + EAT_MS).toISOString().slice(0, 19) + '+03:00'
}
function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function weekday(date: string) {
  return new Date(date + 'T00:00:00Z').getUTCDay() // 0 Sun … 6 Sat
}

// ---------- calendar ----------
const TERMS: Term[] = [
  { term_id: 'T2-2026', name: 'Term 2 · 2026', start: '2026-04-27', end: '2026-07-31' },
  { term_id: 'T3-2026', name: 'Term 3 · 2026', start: '2026-08-24', end: '2026-10-30' },
]
const HOLIDAYS = new Set(['2026-06-01', '2026-10-20']) // Madaraka Day, Mashujaa Day
const HALF_TERM = { from: '2026-06-24', to: '2026-06-26' }

function schoolDaysFor(term: Term) {
  const days: string[] = []
  for (let d = term.start; d <= term.end; d = addDays(d, 1)) {
    const wd = weekday(d)
    if (wd === 0 || wd === 6) continue
    if (HOLIDAYS.has(d)) continue
    if (d >= HALF_TERM.from && d <= HALF_TERM.to) continue
    days.push(d)
  }
  return days
}

// ---------- people ----------
const GIRLS = ['Achieng', 'Wanjiru', 'Nyambura', 'Akinyi', 'Chebet', 'Wambui', 'Atieno', 'Mumbi', 'Njeri', 'Kerubo', 'Moraa', 'Jepkosgei', 'Nafula', 'Awino', 'Wairimu', 'Halima', 'Amina', 'Faith', 'Mercy', 'Grace', 'Joy', 'Purity', 'Esther', 'Sharon', 'Cynthia', 'Brenda', 'Lucy', 'Mwende', 'Zawadi', 'Imani']
const BOYS = ['Otieno', 'Kamau', 'Mwangi', 'Kiprono', 'Omondi', 'Njoroge', 'Barasa', 'Wafula', 'Kibet', 'Mutua', 'Ochieng', 'Kimani', 'Juma', 'Hassan', 'Brian', 'Kevin', 'Dennis', 'Collins', 'Felix', 'Victor', 'Ian', 'Samuel', 'Baraka', 'Tumaini', 'Emmanuel', 'Kipchumba', 'Mutiso', 'Musa', 'Jabari', 'Simba']
const SURNAMES = ['Otieno', 'Kamau', 'Wanjiku', 'Mwangi', 'Odhiambo', 'Kiprop', 'Chepkemoi', 'Mutiso', 'Wekesa', 'Njoroge', 'Onyango', 'Kariuki', 'Maina', 'Ndung’u', 'Owino', 'Rotich', 'Kosgei', 'Muriuki', 'Gitau', 'Nyaga', 'Simiyu', 'Juma', 'Ali', 'Kilonzo', 'Musyoka', 'Omondi', 'Chege', 'Wairimu', 'Achola', 'Langat']

/** Per-school knobs, so schools differ in size, absence level and scanner health. */
interface Profile {
  seed: number
  learnersPerClass: [number, number]
  /** multiplies each learner's absence propensity */
  absence: number
  admissionStart: number
  /** one phone whose palm scanner degrades mid-term (fallback rate jumps) */
  fault: { device: string; from: string } | null
  /** exact enrolment, split across the classes (map network schools); overrides learnersPerClass */
  total?: number
}
const PROFILES: Record<string, Profile> = {
  'SCH-0001': { seed: 20261030, learnersPerClass: [38, 46], absence: 1, admissionStart: 2140, fault: { device: 'DEV-G3', from: '2026-09-14' } },
  'SCH-0002': { seed: 7731, learnersPerClass: [30, 38], absence: 1.3, admissionStart: 3100, fault: null },
  'SCH-0003': { seed: 4417, learnersPerClass: [44, 52], absence: 0.82, admissionStart: 4100, fault: { device: 'DEV-G5', from: '2026-09-21' } },
  'SCH-0004': { seed: 9023, learnersPerClass: [26, 34], absence: 1.12, admissionStart: 5100, fault: null },
  'SCH-0005': { seed: 1180, learnersPerClass: [40, 48], absence: 0.95, admissionStart: 6100, fault: { device: 'DEV-G1', from: '2026-10-05' } },
}

function teachersFor(school_id: string): Teacher[] {
  if (school_id === 'SCH-0001') return TEACHERS
  const initial = () => String.fromCharCode(65 + int(0, 25))
  const name = () => `${pick(['Ms', 'Mr'])} ${initial()}. ${pick(SURNAMES)}`
  return [
    { teacher_id: 'TCH-00', name: `Head teacher · ${initial()}. ${pick(SURNAMES)}` },
    ...[1, 2, 3, 4, 5, 6].map((g) => ({ teacher_id: `TCH-0${g}`, name: name() })),
  ]
}

const TEACHERS: Teacher[] = [
  { teacher_id: 'TCH-00', name: 'Head teacher · R. Mutua' },
  { teacher_id: 'TCH-01', name: 'Ms A. Wekesa' },
  { teacher_id: 'TCH-02', name: 'Mr P. Kiprop' },
  { teacher_id: 'TCH-03', name: 'Ms N. Chege' },
  { teacher_id: 'TCH-04', name: 'Mr D. Onyango' },
  { teacher_id: 'TCH-05', name: 'Ms F. Langat' },
  { teacher_id: 'TCH-06', name: 'Mr S. Gitau' },
  { teacher_id: 'TCH-AD', name: 'System administrator' },
]

const CLASSES: SchoolClass[] = [1, 2, 3, 4, 5, 6].map((g) => ({
  class_id: `CLS-G${g}`,
  name: `Grade ${g}`,
  grade: g,
  teacher_id: `TCH-0${g}`,
}))

const DEVICES: Device[] = CLASSES.map((c) => ({
  device_id: `DEV-G${c.grade}`,
  label: `${c.name} phone`,
  class_id: c.class_id,
  platform: 'Android · PV915 OTG',
}))

// Learner attendance personas (FR-07 needs a mix to flag).
type Persona = 'regular' | 'occasional' | 'chronic' | 'emerging'
interface Sim {
  student: Student
  persona: Persona
  base: number
  prevAbsent: boolean
}

function makeStudents(profile: Profile): Sim[] {
  const sims: Sim[] = []
  let adm = profile.admissionStart
  for (const [ci, c] of CLASSES.entries()) {
    const n = profile.total != null ? Math.floor(profile.total / CLASSES.length) + (ci < profile.total % CLASSES.length ? 1 : 0) : int(profile.learnersPerClass[0], profile.learnersPerClass[1])
    for (let i = 0; i < n; i++) {
      const sex = chance(0.5) ? 'F' : 'M'
      const consentRoll = rand()
      const consent: ConsentStatus = consentRoll < 0.86 ? 'GRANTED' : consentRoll < 0.94 ? 'DECLINED' : 'PENDING'
      const palm = consent === 'GRANTED' && chance(0.96)
      const enrolled_at = palm
        ? chance(0.8)
          ? addDays('2026-02-02', int(0, 60)) // enrolment drive before Term 2
          : addDays('2026-05-04', int(0, 70)) // late enrolments during Term 2
        : null
      const r = rand()
      const persona: Persona = r < 0.74 ? 'regular' : r < 0.9 ? 'occasional' : r < 0.965 ? 'chronic' : 'emerging'
      const base =
        persona === 'regular' ? between(0.004, 0.022)
        : persona === 'occasional' ? between(0.03, 0.065)
        : persona === 'chronic' ? between(0.1, 0.22)
        : between(0.01, 0.03)
      sims.push({
        persona,
        base: base * profile.absence,
        prevAbsent: false,
        student: {
          student_id: `STU-${hex(6)}`,
          admission_no: String(adm++),
          first_name: sex === 'F' ? pick(GIRLS) : pick(BOYS),
          last_name: pick(SURNAMES),
          sex,
          class_id: c.class_id,
          consent,
          palm_enrolled: palm,
          enrolled_at,
        },
      })
    }
  }
  return sims
}

// ---------- attendance generation ----------
const WEEKDAY_FACTOR: Record<number, number> = { 1: 1.3, 2: 0.9, 3: 0.85, 4: 0.9, 5: 1.35 }
function seasonFactor(date: string) {
  if (date >= '2026-04-27' && date <= '2026-05-22') return 1.45 // long rains
  if (date >= '2026-07-06' && date <= '2026-07-24') return 1.12 // cold season
  return 1
}
const EMERGING_FROM = '2026-10-05'

interface DeviceProfile {
  online: number
  fallback: number
}
const DEVICE_PROFILE: Record<string, DeviceProfile> = {
  'DEV-G1': { online: 0.62, fallback: 0.05 },
  'DEV-G2': { online: 0.48, fallback: 0.04 },
  'DEV-G3': { online: 0.55, fallback: 0.035 },
  'DEV-G4': { online: 0.35, fallback: 0.045 },
  'DEV-G5': { online: 0.7, fallback: 0.03 },
  'DEV-G6': { online: 0.42, fallback: 0.04 },
}

function reasonFor(date: string): ReasonCode {
  const r = rand()
  const wet = seasonFactor(date) > 1.3
  if (r < 0.52) return 'UNKNOWN'
  if (r < 0.77) return 'ILLNESS'
  if (r < 0.9) return wet ? 'WEATHER' : 'FAMILY'
  return wet ? 'WEATHER' : 'FAMILY'
}

/** Profiles for schools on the national map, derived from their summary figures. */
const DERIVED = new Map<string, Profile>()

function seedOf(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * A full register for a school that exists on the map only as summary figures. Enrolment
 * matches exactly; the absence level is tuned so term attendance lands on the map's figure
 * (within a fraction of a point), then the rest follows the same patterns as any school.
 */
export function generateNetworkDataset(school: School, spec: { learners: number; attendance: number; termId: string }): Dataset {
  const seed = seedOf(school.school_id)
  const profile: Profile = {
    seed,
    learnersPerClass: [0, 0],
    total: spec.learners,
    absence: Math.min(4, Math.max(0.25, (100 - spec.attendance) / 4.4)),
    admissionStart: 1000 + (seed % 8000),
    fault: null,
  }
  DERIVED.set(school.school_id, profile)
  const termRate = (ds: Dataset) => {
    const t = ds.terms.find((x) => x.term_id === spec.termId) ?? ds.terms[ds.terms.length - 1]
    const recs = ds.records.filter((r) => r.date >= t.start && r.date <= t.end)
    return (recs.filter((r) => r.status !== 'ABSENT').length / recs.length) * 100
  }
  let ds = generateDataset(school)
  const got = termRate(ds)
  if (Math.abs(got - spec.attendance) > 0.25) {
    profile.absence = Math.min(4, Math.max(0.25, (profile.absence * (100 - spec.attendance)) / Math.max(0.3, 100 - got)))
    ds = generateDataset(school)
  }
  return ds
}

export function generateDataset(school: School): Dataset {
  const profile = PROFILES[school.school_id] ?? DERIVED.get(school.school_id)
  if (!profile) throw new Error(`Unknown school ${school.school_id}`)
  rand = mulberry32(profile.seed)
  const teachers = teachersFor(school.school_id)
  const sims = makeStudents(profile)
  const schoolDays: Record<string, string[]> = {}
  for (const t of TERMS) schoolDays[t.term_id] = schoolDaysFor(t)

  const records: AttendanceRecord[] = []
  const syncLog: SyncLogDay[] = []
  const audit: AuditEvent[] = []
  const school_id = school.school_id

  const allDays = TERMS.flatMap((t) => schoolDays[t.term_id])
  for (const date of allDays) {
    for (const cls of CLASSES) {
      const device = DEVICES.find((d) => d.class_id === cls.class_id)!
      const prof = DEVICE_PROFILE[device.device_id]
      const fallback =
        profile.fault && device.device_id === profile.fault.device && date >= profile.fault.from ? 0.19 : prof.fallback
      // One connectivity outcome per phone per day: either it has signal during
      // morning register, or the whole day's queue waits for the next window.
      const online = chance(prof.online)
      const registerClose = eatMs(date, 8, int(25, 50))
      let windowMs: number
      const w = rand()
      if (w < 0.55) windowMs = registerClose + int(10, 120) * 60_000
      else if (w < 0.9) windowMs = registerClose + int(4 * 60, 9 * 60) * 60_000
      else windowMs = registerClose + int(14 * 60, 30 * 60) * 60_000

      let accepted = 0
      let lastSync = 0
      for (const sim of sims) {
        if (sim.student.class_id !== cls.class_id) continue
        let p = sim.base * (WEEKDAY_FACTOR[weekday(date)] ?? 1) * seasonFactor(date)
        if (sim.persona === 'emerging' && date >= EMERGING_FROM) p = 0.38
        if (cls.grade === 1) p *= 1.15
        if (sim.prevAbsent) p = Math.max(p, sim.persona === 'chronic' ? 0.5 : 0.33)
        const absent = chance(Math.min(p, 0.9))
        sim.prevAbsent = absent

        let status: AttendanceStatus = 'PRESENT'
        let captured: number | null = null
        let method: CaptureMethod | null = null
        if (absent) {
          status = 'ABSENT'
        } else {
          const late = chance(sim.persona === 'chronic' ? 0.07 : 0.035)
          status = late ? 'LATE' : 'PRESENT'
          captured = late
            ? eatMs(date, 8, int(5, 59), int(0, 59))
            : eatMs(date, 7, int(15, 59), int(0, 59))
          const canPalm =
            sim.student.palm_enrolled && sim.student.enrolled_at !== null && sim.student.enrolled_at <= date
          if (canPalm && !chance(fallback)) method = 'PALM_VEIN'
          else method = chance(0.9) ? 'QR' : 'AUTHORISED_MANUAL'
        }
        const markedMs = captured ?? registerClose
        const syncMs = online
          ? markedMs + int(3, 95) * 1000
          : windowMs + (chance(0.035) ? int(61, 300) : int(1, 45)) * 1000
        const attempts = online ? 1 : Math.min(8, 1 + Math.ceil(Math.log2(Math.max(2, (syncMs - markedMs) / 120_000))))
        accepted++
        lastSync = Math.max(lastSync, syncMs)
        records.push({
          attendance_id: `ATT-${hex(10)}`,
          school_id,
          student_id: sim.student.student_id,
          class_id: cls.class_id,
          date,
          status,
          reason_code: status === 'ABSENT' ? reasonFor(date) : null,
          marked_by: cls.teacher_id,
          marked_at: toEatIso(markedMs),
          client_mutation_id: `cm-${hex(12)}`,
          captured_at: captured === null ? null : toEatIso(captured),
          synced_at: toEatIso(syncMs),
          capture_method: method,
          capture_device_id: device.device_id,
          sync_attempt_count: attempts,
        })
      }
      const dupes = online ? (chance(0.08) ? 1 : 0) : Math.round(accepted * between(0, 0.07))
      syncLog.push({
        device_id: device.device_id,
        date,
        records_accepted: accepted,
        duplicates_rejected: dupes,
        failed_attempts: online ? 0 : int(1, 6),
        last_sync_at: toEatIso(lastSync),
        window_opened_at: online ? null : toEatIso(windowMs),
      })
      if (dupes > 0) {
        audit.push({
          id: `AUD-${hex(8)}`,
          at: toEatIso(lastSync),
          actor: device.label,
          role: 'SYSTEM',
          action: 'DUPLICATE_REJECTED',
          target: device.device_id,
          detail: `${dupes} retransmitted record${dupes > 1 ? 's' : ''} ignored (client_mutation_id already committed)`,
        })
      }
    }
  }

  // A few teacher corrections: learner marked absent, then arrived after register close.
  const absences = records.filter((r) => r.status === 'ABSENT')
  for (let i = 0; i < 46; i++) {
    const r = pick(absences)
    if (r.status !== 'ABSENT') continue
    r.status = 'LATE'
    r.reason_code = null
    r.capture_method = 'AUTHORISED_MANUAL'
    const at = eatMs(r.date, 10, int(0, 59))
    r.captured_at = toEatIso(at)
    const sim = sims.find((s) => s.student.student_id === r.student_id)!
    audit.push({
      id: `AUD-${hex(8)}`,
      at: toEatIso(at + 60_000),
      actor: teachers.find((t) => t.teacher_id === r.marked_by)!.name,
      role: 'CLASS_TEACHER',
      action: 'ATTENDANCE_CORRECTED',
      target: `${sim.student.first_name} ${sim.student.last_name} (${sim.student.admission_no})`,
      detail: `${r.date}: ABSENT → LATE, arrived after register closed`,
    })
  }

  // Enrolment and consent trail.
  for (const { student: s } of sims) {
    if (s.consent !== 'PENDING') {
      const at = s.enrolled_at ? addDays(s.enrolled_at, -int(3, 20)) : addDays('2026-01-26', int(0, 30))
      audit.push({
        id: `AUD-${hex(8)}`,
        at: toEatIso(eatMs(at, 10, int(0, 59))),
        actor: 'School administrator',
        role: 'SCHOOL_ADMIN',
        action: 'CONSENT_RECORDED',
        target: `${s.first_name} ${s.last_name} (${s.admission_no})`,
        detail: s.consent === 'GRANTED' ? 'Guardian consent to palm-vein enrolment recorded' : 'Guardian declined palm-vein enrolment, learner uses QR card',
      })
    }
    if (s.enrolled_at) {
      audit.push({
        id: `AUD-${hex(8)}`,
        at: toEatIso(eatMs(s.enrolled_at, 11, int(0, 59))),
        actor: 'School administrator',
        role: 'SCHOOL_ADMIN',
        action: 'PALM_ENROLLED',
        target: `${s.first_name} ${s.last_name} (${s.admission_no})`,
        detail: 'Template stored on enrolment device; only student_id leaves the device',
      })
    }
  }

  audit.push(
    {
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs('2026-08-24', 9, 12)),
      actor: teachers[0].name,
      role: 'HEAD_TEACHER',
      action: 'THRESHOLD_CHANGED',
      target: 'Absence rule · recent absences',
      detail: '4 → 3 absences in the last 10 school days',
    },
    {
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs('2026-05-11', 14, 30)),
      actor: teachers[0].name,
      role: 'HEAD_TEACHER',
      action: 'THRESHOLD_CHANGED',
      target: 'Absence rule · term attendance',
      detail: 'Flag below 85% → below 90%',
    },
  )
  const denied: [string, string, string][] = [
    ['2026-09-03', teachers[2].name, 'Requested Grade 5 roster: not assigned to class'],
    ['2026-09-17', teachers[4].name, 'Requested learner history outside assigned class'],
    ['2026-10-01', 'Unknown client', 'Token for another school_id: request rejected'],
    ['2026-10-14', teachers[6].name, 'Tried to open capture diagnostics: role not permitted'],
    ['2026-06-09', teachers[1].name, 'Requested Grade 3 roster: not assigned to class'],
  ]
  for (const [d, who, detail] of denied) {
    audit.push({
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs(d, int(8, 15), int(0, 59))),
      actor: who,
      role: who === 'Unknown client' ? 'SYSTEM' : 'CLASS_TEACHER',
      action: 'ACCESS_DENIED',
      target: 'API resolver',
      detail,
    })
  }
  audit.sort((a, b) => (a.at < b.at ? 1 : -1))

  // Offline identification trials (synthetic score distributions).
  const idTrials: IdTrial[] = []
  for (let i = 0; i < 1400; i++) {
    const poor = chance(0.035)
    const score = poor ? normal(560, 90) : normal(860, 85)
    idTrials.push({ kind: 'GENUINE', score: Math.round(Math.min(1000, Math.max(0, score))), device_id: pick(DEVICES).device_id })
  }
  for (let i = 0; i < 4200; i++) {
    const score = normal(330, 105)
    idTrials.push({ kind: 'IMPOSTOR', score: Math.round(Math.min(1000, Math.max(0, score))), device_id: pick(DEVICES).device_id })
  }

  return {
    generated_note: 'Synthetic data: no real learners, staff or school.',
    school,
    teachers,
    classes: CLASSES,
    students: sims.map((s) => s.student),
    terms: TERMS,
    schoolDays,
    devices: DEVICES,
    records,
    syncLog,
    audit,
    idTrials,
  }
}
