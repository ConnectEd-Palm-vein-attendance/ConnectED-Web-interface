/*
 * Live attendance from the ConnectEd API (server/analytics/views.mjs): real mirrored registers,
 * summarised on the server. A school uses these as soon as it has synced a register; until
 * then the pages fall back to the synthetic demo dataset and say so.
 *
 * Rates are percentages, or null where nothing was marked (a missing register is not 0%).
 */
import { useQuery } from '@tanstack/react-query'
import { AccessDenied, type Session } from './api'
import type { AbsenceRules, Severity } from './rules'
import type { AttendanceStatus, ReasonCode } from './types'

export interface LiveHeader {
  source: 'live'
  school: { id: string; name: string; county: string }
  asOf: string
  period: { from: string; to: string; term: { name: string; start: string; end: string } | null }
  calendarConfigured: boolean
  schoolDays: number
  remainingSchoolDays: number
  rules: AbsenceRules
}

export interface LiveDay {
  date: string
  marked: number
  present: number
  late: number
  absent: number
  rate: number | null
  /** class registers that arrived that day, of those expected */
  registers: number
  expected: number
}

export interface LiveClassRow {
  classId: string
  name: string
  form: number | null
  learners: number
  rate: number | null
  lastDayRate: number | null
  recentRate: number | null
  flagged: number
  high: number
  chronic: number
  completeness: number | null
  recentCompleteness: number | null
}

export interface LiveOverview extends LiveHeader {
  classId: string | null
  learners: number
  termRate: number | null
  recentRate: number | null
  priorRate: number | null
  lastDay: LiveDay
  completeness: number
  recentCompleteness: number
  flagged: number
  highFlags: number
  chronic: number
  daily: LiveDay[]
  byClass: LiveClassRow[]
  weekdays: { day: string; absenceRate: number | null; marked: number }[]
  reasons: Partial<Record<ReasonCode, number>>
}

export interface LiveFlag {
  studentId: string
  name: string
  admissionNo: string
  classId: string
  className: string
  severity: Severity
  reasons: string[]
  termRate: number
  windowAbsences: number
  streak: number
  unmarkedDays: number
  lastAttended: string | null
  trend: number | null
  recent: { date: string; status: AttendanceStatus }[]
}

export interface LiveRegister extends LiveHeader {
  cls: { id: string; name: string; form: number | null; learners: number }
  days: string[]
  missingDays: string[]
  registersThisTerm: number
  rows: {
    studentId: string
    name: string
    admissionNo: string
    gender: string | null
    cells: Record<string, AttendanceStatus>
    termRate: number | null
    absences: number
    lates: number
    severity: Severity | null
    reasons: string[]
  }[]
  weekly: { week: string; classRate: number | null; schoolRate: number | null; registers: number; schoolDays: number }[]
  /** false for class teachers: no school-wide figures are sent */
  compareSchool: boolean
  termRate: number | null
}

export interface LiveLearner extends LiveHeader {
  student: { id: string; name: string; admissionNo: string; gender: string | null; status: string }
  cls: { id: string; name: string }
  termDays: string[]
  classRegisterDays: string[]
  history: { date: string; status: AttendanceStatus; reason: ReasonCode | null; time: string | null; method: string | null }[]
  termRate: number | null
  classRate: number | null
  absences: number
  lates: number
  state: {
    severity: Severity | null
    reasons: string[]
    streak: number
    unmarkedDays: number
    lastPresent: string | null
    rateRecent: number | null
    ratePrior: number | null
    windowAbsences: number
    weekdayAbsence: Record<string, { marked: number; absent: number }>
  } | null
  methods: Record<string, number> | null
  minimised: boolean
}

export class NotLive extends Error {}

async function call<T>(path: string, s: Session, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const q = new URLSearchParams()
  if (s.role === 'SYSTEM_ADMIN') q.set('schoolId', s.schoolId)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v))
  let res: Response
  try {
    res = await fetch(`/api/${path}${q.size ? `?${q}` : ''}`)
  } catch {
    throw new NotLive("Can't reach the server.")
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 403) throw new AccessDenied(data.error ?? 'Not allowed.')
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`)
  return data as T
}

export const liveOverview = (s: Session) => call<LiveOverview>('analytics/overview', s)
export const liveFlags = (s: Session) => call<LiveHeader & { flags: LiveFlag[] }>('analytics/flags', s)
export const liveRegister = (s: Session, classId: string, weeks: number) => call<LiveRegister>(`analytics/classes/${encodeURIComponent(classId)}`, s, { weeks })
export const liveLearner = (s: Session, studentId: string) => call<LiveLearner>(`analytics/learner/${encodeURIComponent(studentId)}`, s)

/**
 * The check behind "does this school have synced registers?". A failure stays a failure: only
 * a real answer of "no" may put demo data on screen (Layout shows the error and a retry).
 */
export function useLiveQuery(s: Session) {
  return useQuery({
    queryKey: ['live', s.schoolId],
    queryFn: () => call<{ live: boolean; asOf: string | null }>('analytics/availability', s),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: 2,
  })
}

/** Whether the school in view has synced registers, and up to when. Undefined while unknown. */
export function useLiveStatus(s: Session) {
  return useLiveQuery(s).data
}

/** 'loading' while asking; then whether the pages should show live data. */
export function useLive(s: Session): boolean | 'loading' {
  const st = useLiveStatus(s)
  return st ? st.live : 'loading'
}

/** Pages that switch to live data when the school has it. */
export const LIVE_PAGES = ['/insights', '/overview', '/classes', '/early-warning', '/learners', '/calendar', '/reports', '/capture', '/rules']

/** "18 of 20 registers" style wording for how complete a figure's data is. */
export function completenessNote(share: number | null | undefined) {
  if (share === null || share === undefined || share >= 0.995) return null
  return `${Math.round(share * 100)}% of expected registers received`
}

// ---------------------------------------------------------------- term report
export interface LiveReport extends LiveHeader {
  classRows: {
    classId: string
    name: string
    learners: number
    learnerDays: number
    present: number
    late: number
    absent: number
    rate: number | null
    chronic: number
    flagged: number
    completeness: number | null
  }[]
  learnerRows: { studentId: string; name: string; admissionNo: string; className: string; days: number; present: number; late: number; absent: number; rate: number | null; severity: Severity | null }[]
  completeness: number
}
export const liveReport = (s: Session) => call<LiveReport>('analytics/report', s)

// ---------------------------------------------------------------- capture & sync
export interface LiveCapture {
  school: { id: string; name: string }
  asOf: string
  period: LiveHeader['period']
  calendarConfigured: boolean
  records: number
  checkins: number
  latency: { median: number | null; p95: number | null; max: number | null; within15: number | null }
  bins: { label: string; count: number; share: number }[]
  weekly: { week: string; medianMin: number | null; checkins: number; palm: number | null; qr: number | null; manual: number | null }[]
  retried: number
  devices: {
    deviceId: string
    classes: string[]
    records: number
    lastCapture: string
    lastSync: string | null
    medianMin: number | null
    fallbackShare: number | null
    batches: number
    rejected: number
    duplicates: number
    lastBatchAt: string | null
  }[]
  sync: { batches: number; accepted: number; duplicates: number; stale: number; rejected: number; retried: number }
}
export const liveCapture = (s: Session) => call<LiveCapture>('analytics/capture', s)

// ---------------------------------------------------------------- absence rules (shared, per school)
export interface ServerRules {
  schoolId: string
  rules: AbsenceRules
  isDefault: boolean
  updatedBy: string | null
  updatedAt: string | null
}
export const getServerRules = (s: Session) => call<ServerRules>('rules', s)
export async function putServerRules(s: Session, rules: AbsenceRules): Promise<ServerRules> {
  const res = await fetch('/api/rules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ schoolId: s.schoolId, rules }) })
  const data = await res.json().catch(() => ({}))
  if (res.status === 403) throw new AccessDenied(data.error ?? 'Not allowed.')
  if (!res.ok) throw new Error(data.error ?? `Saving failed (${res.status}).`)
  return data as ServerRules
}
/** The early-warning list as it would be under draft rules (nothing is saved). */
export const previewFlags = (s: Session, r: AbsenceRules) =>
  call<LiveHeader & { flags: LiveFlag[] }>('analytics/flags', s, { windowDays: r.windowDays, windowAbsences: r.windowAbsences, consecutive: r.consecutive, termRateBelow: r.termRateBelow })
