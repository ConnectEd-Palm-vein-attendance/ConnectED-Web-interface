// Shapes follow the CSG AttendanceRecord core fields plus the *proposed* research
// extension fields (vault/CSG-Alignment/Schema-Extensions.md). The extensions are not
// yet approved CSG schema; they live here so the dashboard can be built against them.

export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT'
export type CaptureMethod = 'PALM_VEIN' | 'QR' | 'AUTHORISED_MANUAL'
export type Role = 'SYSTEM_ADMIN' | 'SCHOOL_ADMIN' | 'HEAD_TEACHER' | 'CLASS_TEACHER' | 'COUNSELLOR'
export type ConsentStatus = 'GRANTED' | 'DECLINED' | 'PENDING'
export type ReasonCode = 'ILLNESS' | 'FAMILY' | 'WEATHER' | 'UNKNOWN'

export interface School {
  school_id: string
  name: string
  county: string
  /** where the school sits on the map; names match the geoBoundaries data */
  constituency?: string
  ward?: string
}

export interface Teacher {
  teacher_id: string
  name: string
}

export interface SchoolClass {
  class_id: string
  name: string
  grade: number
  teacher_id: string
}

export interface Student {
  student_id: string
  admission_no: string
  first_name: string
  last_name: string
  sex: 'F' | 'M'
  class_id: string
  consent: ConsentStatus
  palm_enrolled: boolean
  enrolled_at: string | null
}

export interface Term {
  term_id: string
  name: string
  start: string // yyyy-mm-dd
  end: string
}

export interface Device {
  device_id: string
  label: string
  class_id: string
  platform: 'Android · PV915 OTG' | 'Windows · PV915'
}

export interface AttendanceRecord {
  // core CSG fields
  attendance_id: string
  school_id: string
  student_id: string
  class_id: string
  date: string // yyyy-mm-dd
  status: AttendanceStatus
  reason_code: ReasonCode | null
  marked_by: string
  marked_at: string // ISO
  // proposed research extensions
  client_mutation_id: string
  captured_at: string | null // null for absences (marked at register close)
  synced_at: string
  capture_method: CaptureMethod | null
  capture_device_id: string
  sync_attempt_count: number
}

/** One row per device per school day. Mirrors the sync_log table in Ch4. */
export interface SyncLogDay {
  device_id: string
  date: string
  records_accepted: number
  duplicates_rejected: number
  failed_attempts: number
  last_sync_at: string
  /** when the phone regained signal and began flushing its queue; null if it had signal all morning */
  window_opened_at: string | null
}

export interface AuditEvent {
  id: string
  at: string
  actor: string
  role: Role | 'SYSTEM'
  action:
    | 'ATTENDANCE_CORRECTED'
    | 'PALM_ENROLLED'
    | 'CONSENT_RECORDED'
    | 'THRESHOLD_CHANGED'
    | 'DUPLICATE_REJECTED'
    | 'ACCESS_DENIED'
    | 'FLAG_STATUS_CHANGED'
  target: string
  detail: string
}

/** Offline identification trial (MR-Model-Validation). Scores on the Android SDK's 0–1000 scale. */
export interface IdTrial {
  kind: 'GENUINE' | 'IMPOSTOR'
  score: number
  device_id: string
}

export interface Dataset {
  generated_note: string
  school: School
  teachers: Teacher[]
  classes: SchoolClass[]
  students: Student[]
  terms: Term[]
  schoolDays: Record<string, string[]> // term_id -> dates
  devices: Device[]
  records: AttendanceRecord[]
  syncLog: SyncLogDay[]
  audit: AuditEvent[]
  idTrials: IdTrial[]
}
