import type {
  AttendanceRecord,
  AttendanceStatus,
  AuditEvent,
  CaptureMethod,
  ConsentStatus,
  Dataset,
  Device,
  IdTrial,
  ReasonCode,
  SchoolClass,
  SchoolSpec,
  Student,
  SyncLogDay,
  Teacher,
  Term,
} from './types'

/*
 * Synthetic schools for building the dashboard before real data exists.
 * Deterministic (seeded per school), so every reload shows the same learners and numbers.
 * Nothing here is a real learner or teacher. Names and places of Angaza's member schools
 * come from src/data/schools.ts; every figure attached to them is invented. The patterns (Monday/Friday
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
let rand = mulberry32(1)
const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1))
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]
const chance = (p: number) => rand() < p
function normal(mean: number, sd: number) {
  const u = Math.max(rand(), 1e-9)
  const v = rand()
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
const HEX = '0123456789abcdef'
function hex(n: number) {
  let s = ''
  for (let i = 0; i < n; i++) s += HEX[Math.floor(rand() * 16)]
  return s
}

// ---------- time helpers (school runs on EAT, UTC+3) ----------
const EAT_MS = 3 * 3600_000
/** ms since epoch for a local EAT wall-clock time on a date */
export function eatMs(date: string, hour: number, minute = 0, second = 0) {
  return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hour, minute, second) - EAT_MS
}
const pad2 = (n: number) => (n < 10 ? '0' : '') + n
const dayLabel = new Map<number, string>()
/** EAT wall-clock ISO string. Hand-rolled: Date#toISOString was most of the generation time. */
export function toEatIso(ms: number) {
  const t = Math.floor((ms + EAT_MS) / 1000)
  const day = Math.floor(t / 86400)
  let d = dayLabel.get(day)
  if (!d) dayLabel.set(day, (d = new Date(day * 86400_000).toISOString().slice(0, 10)))
  const sec = t - day * 86400
  return `${d}T${pad2(Math.floor(sec / 3600))}:${pad2(Math.floor((sec % 3600) / 60))}:${pad2(sec % 60)}+03:00`
}
function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Monday of the week a date falls in. */
export function weekOf(date: string) {
  const d = new Date(date + 'T00:00:00Z')
  const wd = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() - (wd - 1))
  return d.toISOString().slice(0, 10)
}
/** move a weekend date forward to Monday */
function weekdayOnOrAfter(date: string) {
  let d = date
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1)
  return d
}
const weekdays = new Map<string, number>()
export function weekday(date: string) {
  let wd = weekdays.get(date)
  if (wd === undefined) weekdays.set(date, (wd = new Date(date + 'T00:00:00Z').getUTCDay())) // 0 Sun … 6 Sat
  return wd
}

// ---------- calendar ----------
export const TERMS: Term[] = [
  { term_id: 'T2-2026', name: 'Term 2 · 2026', start: '2026-04-27', end: '2026-07-31' },
  { term_id: 'T3-2026', name: 'Term 3 · 2026', start: '2026-08-24', end: '2026-10-30' },
]
// Biometric consent gate: see PALM_GO_LIVE in schools.ts. Each school's spec says when (or
// whether) its palm capture went live; before that everything is QR or authorised manual.
const CONSENT_FORMS_FROM = '2026-09-11'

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

/** Every school in the network follows the same national calendar. */
export const SCHOOL_DAYS: Record<string, string[]> = Object.fromEntries(TERMS.map((t) => [t.term_id, schoolDaysFor(t)]))

// ---------- people ----------
const GIRLS = ['Achieng', 'Wanjiru', 'Nyambura', 'Akinyi', 'Chebet', 'Wambui', 'Atieno', 'Mumbi', 'Njeri', 'Kerubo', 'Moraa', 'Jepkosgei', 'Nafula', 'Awino', 'Wairimu', 'Halima', 'Amina', 'Faith', 'Mercy', 'Grace', 'Joy', 'Purity', 'Esther', 'Sharon', 'Cynthia', 'Brenda', 'Lucy', 'Mwende', 'Zawadi', 'Imani']
const BOYS = ['Otieno', 'Kamau', 'Mwangi', 'Kiprono', 'Omondi', 'Njoroge', 'Barasa', 'Wafula', 'Kibet', 'Mutua', 'Ochieng', 'Kimani', 'Juma', 'Hassan', 'Brian', 'Kevin', 'Dennis', 'Collins', 'Felix', 'Victor', 'Ian', 'Samuel', 'Baraka', 'Tumaini', 'Emmanuel', 'Kipchumba', 'Mutiso', 'Musa', 'Jabari', 'Simba']
const SURNAMES = ['Otieno', 'Kamau', 'Wanjiku', 'Mwangi', 'Odhiambo', 'Kiprop', 'Chepkemoi', 'Mutiso', 'Wekesa', 'Njoroge', 'Onyango', 'Kariuki', 'Maina', 'Ndung’u', 'Owino', 'Rotich', 'Kosgei', 'Muriuki', 'Gitau', 'Nyaga', 'Simiyu', 'Juma', 'Ali', 'Kilonzo', 'Musyoka', 'Omondi', 'Chege', 'Wairimu', 'Achola', 'Langat']

interface NameSet {
  girls: readonly string[]
  boys: readonly string[]
  surnames: readonly string[]
}
const NAMES: Record<string, NameSet> = {
  Kenya: { girls: GIRLS, boys: BOYS, surnames: SURNAMES },
  Rwanda: {
    girls: ['Uwase', 'Ishimwe', 'Mukamana', 'Uwimana', 'Ingabire', 'Umutoni', 'Keza', 'Iradukunda', 'Mutesi', 'Nishimwe', 'Uwera', 'Igiraneza'],
    boys: ['Mugisha', 'Niyonzima', 'Habimana', 'Kwizera', 'Nshuti', 'Hirwa', 'Manzi', 'Ndayisaba', 'Bizimana', 'Shema', 'Gatete', 'Cyusa'],
    surnames: ['Uwimana', 'Habyarimana', 'Niyonsenga', 'Mukeshimana', 'Nsengiyumva', 'Hakizimana', 'Twagirimana', 'Nzeyimana', 'Bizimana', 'Uwizeye', 'Mugabo', 'Kayitesi'],
  },
  Uganda: {
    girls: ['Nakato', 'Babirye', 'Atuhaire', 'Kemigisha', 'Ainembabazi', 'Natukunda', 'Kyomuhendo', 'Asiimwe', 'Akankunda', 'Mbabazi'],
    boys: ['Mugisha', 'Tumusiime', 'Byaruhanga', 'Ahimbisibwe', 'Kato', 'Waiswa', 'Muhwezi', 'Tusiime', 'Arinaitwe', 'Kamugisha'],
    surnames: ['Tumwine', 'Byamukama', 'Twinomujuni', 'Ainomugisha', 'Kamugisha', 'Turyahabwe', 'Rwakishaya', 'Bainomugisha', 'Natukunda', 'Mugume'],
  },
  'DR Congo': {
    girls: ['Grace', 'Esther', 'Merveille', 'Gloire', 'Divine', 'Rachel', 'Prisca', 'Nadine', 'Chantal', 'Ornella'],
    boys: ['Patrick', 'Christian', 'Jonathan', 'Exaucé', 'Glody', 'Benjamin', 'Héritier', 'Junior', 'Joël', 'Daniel'],
    surnames: ['Ilunga', 'Mukendi', 'Kalala', 'Kasongo', 'Mwamba', 'Banza', 'Ngoy', 'Kabongo', 'Tshibanda', 'Mbuyi'],
  },
  Ghana: {
    girls: ['Ama', 'Akosua', 'Abena', 'Efua', 'Adwoa', 'Yaa', 'Esi', 'Akua', 'Afua', 'Dzifa', 'Selorm', 'Mawusi'],
    boys: ['Kwame', 'Kofi', 'Kwaku', 'Yaw', 'Kojo', 'Kwabena', 'Kwesi', 'Selasi', 'Elikem', 'Edem', 'Mawuli', 'Senyo'],
    surnames: ['Mensah', 'Agbeko', 'Asante', 'Owusu', 'Boateng', 'Amoah', 'Kpodo', 'Atanga', 'Ayamga', 'Akolgo', 'Adjei', 'Tetteh'],
  },
  'Sierra Leone': {
    girls: ['Fatmata', 'Mariama', 'Aminata', 'Isatu', 'Hawa', 'Kadiatu', 'Adama', 'Zainab', 'Christiana', 'Mabinty'],
    boys: ['Mohamed', 'Ibrahim', 'Abu', 'Alhaji', 'Sorie', 'Foday', 'Sheku', 'Augustine', 'Samuel', 'Abdul'],
    surnames: ['Kamara', 'Sesay', 'Conteh', 'Bangura', 'Koroma', 'Turay', 'Kanu', 'Mansaray', 'Fofanah', 'Kargbo'],
  },
}

interface Built {
  teachers: Teacher[]
  classes: SchoolClass[]
  devices: Device[]
}
function buildSchool(spec: SchoolSpec): Built {
  const teachers: Teacher[] = [
    { teacher_id: 'TCH-00', name: `${spec.level === 'SECONDARY' ? 'Principal' : 'Head teacher'} · ${spec.teachers[0]}` },
    ...spec.classNames.map((_, i) => ({ teacher_id: `TCH-0${i + 1}`, name: spec.teachers[i + 1] })),
    { teacher_id: 'TCH-AD', name: 'System administrator' },
  ]
  const classes: SchoolClass[] = spec.classNames.map((name, i) => ({
    class_id: `CLS-G${i + 1}`,
    name,
    grade: i + 1,
    teacher_id: `TCH-0${i + 1}`,
  }))
  const devices: Device[] = classes.map((c) => ({
    device_id: `DEV-G${c.grade}`,
    label: `${c.name} phone`,
    class_id: c.class_id,
    // QR-only schools (consent gate not passed) use the phone camera; no palm scanner is issued.
    platform: spec.palmGoLive ? 'Android · PV915 OTG' : 'Android · QR camera',
  }))
  return { teachers, classes, devices }
}

// Learner attendance personas (FR-07 needs a mix to flag).
type Persona = 'regular' | 'occasional' | 'chronic' | 'emerging'
interface Sim {
  student: Student
  persona: Persona
  base: number
  prevAbsent: boolean
}

function makeStudents(spec: SchoolSpec, classes: SchoolClass[]): Sim[] {
  const sims: Sim[] = []
  const goLive = spec.palmGoLive
  let adm = spec.admissionFrom
  const names = NAMES[spec.country] ?? NAMES.Kenya
  for (const c of classes) {
    const n = int(spec.classSize[0], spec.classSize[1])
    for (let i = 0; i < n; i++) {
      const roll: 'F' | 'M' = chance(0.5) ? 'F' : 'M' // always drawn, so every school keeps its sequence
      const sex = spec.gender === 'GIRLS' ? 'F' : spec.gender === 'BOYS' ? 'M' : roll
      const consentRoll = rand()
      const consent: ConsentStatus = consentRoll < spec.consent[0] ? 'GRANTED' : consentRoll < spec.consent[1] ? 'DECLINED' : 'PENDING'
      const palm = goLive !== null && consent === 'GRANTED' && chance(0.96)
      const enrolled_at =
        palm && goLive
          ? weekdayOnOrAfter(
              chance(0.8)
                ? addDays(goLive, int(0, 11)) // enrolment drive, first two weeks of Sprint 2
                : addDays(goLive, int(14, 38)), // catch-up enrolments
            )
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
        base: base * spec.absenceFactor,
        prevAbsent: false,
        student: {
          student_id: `STU-${hex(6)}`,
          admission_no: String(adm++),
          first_name: sex === 'F' ? pick(names.girls) : pick(names.boys),
          last_name: pick(names.surnames),
          sex,
          class_id: c.class_id,
          consent,
          palm_enrolled: palm,
          enrolled_at,
          left_on: null,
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
function reasonFor(date: string): ReasonCode {
  const r = rand()
  const wet = seasonFactor(date) > 1.3
  if (r < 0.52) return 'UNKNOWN'
  if (r < 0.77) return 'ILLNESS'
  if (r < 0.9) return wet ? 'WEATHER' : 'FAMILY'
  return wet ? 'WEATHER' : 'FAMILY'
}

export function generateDataset(spec: SchoolSpec): Dataset {
  rand = mulberry32(spec.seed) // same school on every call
  const { teachers: TEACHERS, classes: CLASSES, devices: DEVICES } = buildSchool(spec)
  const fault = spec.scannerFault ? { device: `DEV-G${spec.scannerFault.classIndex + 1}`, from: spec.scannerFault.from } : null
  const sims = makeStudents(spec, CLASSES)
  const schoolDays = SCHOOL_DAYS

  const records: AttendanceRecord[] = []
  const syncLog: SyncLogDay[] = []
  const audit: AuditEvent[] = []
  const school_id = spec.school_id
  const teacherById = new Map(TEACHERS.map((t) => [t.teacher_id, t]))
  const simById = new Map(sims.map((x) => [x.student.student_id, x]))

  // A few learners transfer out during Term 3. Their palm template is deactivated, not
  // deleted (DR-Data-Retention-Policy), and they stop appearing in registers.
  const t3 = schoolDays['T3-2026']
  for (let i = 0; i < 5; i++) {
    const sim = pick(sims)
    if (sim.student.left_on) continue
    sim.student.left_on = t3[int(t3.indexOf('2026-09-21'), t3.indexOf('2026-10-16'))]
  }

  const allDays = TERMS.flatMap((t) => schoolDays[t.term_id])
  for (const date of allDays) {
    for (const cls of CLASSES) {
      const device = DEVICES[cls.grade - 1]
      const prof = spec.devices[cls.grade - 1]
      const fallback = fault && device.device_id === fault.device && date >= fault.from ? 0.19 : prof.fallback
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
        if (sim.student.left_on && date >= sim.student.left_on) continue
        let p = sim.base * (WEEKDAY_FACTOR[weekday(date)] ?? 1) * seasonFactor(date)
        if (sim.persona === 'emerging' && date >= EMERGING_FROM) p = 0.38
        if (cls.grade === 1) p *= 1.15 // youngest class misses more days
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
    const sim = simById.get(r.student_id)!
    audit.push({
      id: `AUD-${hex(8)}`,
      at: toEatIso(at + 60_000),
      actor: teacherById.get(r.marked_by)!.name,
      role: 'CLASS_TEACHER',
      action: 'ATTENDANCE_CORRECTED',
      target: `${sim.student.first_name} ${sim.student.last_name} (${sim.student.admission_no})`,
      detail: `${r.date}: ABSENT → LATE, arrived after register closed`,
    })
  }

  // Enrolment and consent trail.
  for (const { student: s } of sims) {
    if (s.consent !== 'PENDING') {
      const at = s.enrolled_at
        ? [addDays(s.enrolled_at, -int(1, 3)), CONSENT_FORMS_FROM].sort()[1]
        : addDays(CONSENT_FORMS_FROM, int(0, 35))
      audit.push({
        id: `AUD-${hex(8)}`,
        at: toEatIso(eatMs(at, 10, int(0, 59))),
        actor: 'System administrator',
        role: 'ADMIN',
        action: 'CONSENT_RECORDED',
        target: `${s.first_name} ${s.last_name} (${s.admission_no})`,
        detail: s.consent === 'GRANTED' ? 'Guardian consent to palm-vein enrolment recorded' : 'Guardian declined palm-vein enrolment, learner uses QR card',
      })
    }
    if (s.enrolled_at) {
      audit.push({
        id: `AUD-${hex(8)}`,
        at: toEatIso(eatMs(s.enrolled_at, 11, int(0, 59))),
        actor: 'System administrator',
        role: 'ADMIN',
        action: 'PALM_ENROLLED',
        target: `${s.first_name} ${s.last_name} (${s.admission_no})`,
        detail: 'Template stored on enrolment device; only student_id leaves the device',
      })
    }
  }

  for (const { student: s } of sims) {
    if (!s.left_on) continue
    audit.push({
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs(s.left_on, 12, int(0, 59))),
      actor: 'System administrator',
      role: 'ADMIN',
      action: 'TEMPLATE_DEACTIVATED',
      target: `${s.first_name} ${s.last_name} (${s.admission_no})`,
      detail: s.palm_enrolled
        ? 'Learner transferred out: palm template deactivated (kept for audit, no longer matchable)'
        : 'Learner transferred out: QR card revoked',
    })
  }

  audit.push(
    {
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs('2026-08-24', 9, 12)),
      actor: TEACHERS[0].name,
      role: 'HEAD_TEACHER',
      action: 'THRESHOLD_CHANGED',
      target: 'Absence rule · recent absences',
      detail: '4 → 3 absences in the last 10 school days',
    },
    {
      id: `AUD-${hex(8)}`,
      at: toEatIso(eatMs('2026-05-11', 14, 30)),
      actor: TEACHERS[0].name,
      role: 'HEAD_TEACHER',
      action: 'THRESHOLD_CHANGED',
      target: 'Absence rule · term attendance',
      detail: 'Flag below 85% → below 90%',
    },
  )
  const nc = CLASSES.length
  const classTeacher = (k: number) => TEACHERS[1 + ((k - 1) % nc)].name
  const className = (i: number) => CLASSES[i % nc].name
  const denied: [string, string, string][] = [
    ['2026-09-03', classTeacher(2), `Requested ${className(4)} roster: not assigned to class`],
    ['2026-09-17', classTeacher(4), 'Requested learner history outside assigned class'],
    ['2026-10-01', 'Unknown client', 'Token for another school_id: request rejected'],
    ['2026-10-14', classTeacher(6), 'Tried to open capture diagnostics: role not permitted'],
    ['2026-06-09', classTeacher(1), `Requested ${className(2)} roster: not assigned to class`],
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

  // Offline identification trials (synthetic score distributions). A QR-only school has no
  // palm scanners and no palm data, so it has no trials either.
  const idTrials: IdTrial[] = []
  if (spec.palmGoLive) {
    for (let i = 0; i < 1400; i++) {
      const poor = chance(0.035)
      const score = poor ? normal(560, 90) : normal(860, 85)
      idTrials.push({ kind: 'GENUINE', score: Math.round(Math.min(1000, Math.max(0, score))), device_id: pick(DEVICES).device_id })
    }
    for (let i = 0; i < 4200; i++) {
      const score = normal(330, 105)
      idTrials.push({ kind: 'IMPOSTOR', score: Math.round(Math.min(1000, Math.max(0, score))), device_id: pick(DEVICES).device_id })
    }
  }

  return {
    generated_note: 'Synthetic data: the school is an Angaza member school, but every learner, teacher and figure is invented.',
    school: {
      school_id,
      name: spec.name,
      county: spec.county,
      country: spec.country,
      town: spec.town,
      lat: spec.lat,
      lng: spec.lng,
      level: spec.level,
      gender: spec.gender,
      location_confidence: spec.location_confidence,
      pilot: spec.pilot,
    },
    teachers: TEACHERS,
    classes: CLASSES,
    students: sims.map((s) => s.student),
    terms: TERMS,
    schoolDays,
    devices: DEVICES,
    records,
    syncLog,
    audit,
    idTrials,
    palmGoLive: spec.palmGoLive,
  }
}
