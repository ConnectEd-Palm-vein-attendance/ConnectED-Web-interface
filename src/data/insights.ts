/*
 * Live insights from the ConnectEd API (server/analytics/). Real mirrored attendance, analysed
 * on the server after every sync; nothing is computed here.
 */
import { AccessDenied } from './api'
import type { AttendanceStatus } from './types'

export type InsightSeverity = 'HIGH' | 'MEDIUM' | 'LOW'
export type InsightTheme = 'attendance' | 'learners' | 'data'
export type InsightStatus = 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED'

/** The numbers an insight's chart is drawn from (server/analytics/explain.mjs). */
export type InsightVisual =
  | { kind: 'change'; series: { date: string; rate: number | null }[]; recentFrom: string; baseline: number; rate: number; drivers: { name: string; value: number }[]; driverLabel: string }
  | { kind: 'weekly'; weeks: { week: string; rate: number }[]; perWeek: number }
  | { kind: 'days'; days: { date: string; rate: number | null; focus: boolean }[]; usual: number | null }
  | { kind: 'weekdays'; rows: { day: string; absence: number | null }[]; focus: string }
  | { kind: 'classes'; classes: { name: string; rate: number; focus: boolean }[]; median: number }
  | { kind: 'projection'; soFar: number; recent: number; projected: number; target: number; required: number }
  | { kind: 'learners'; focusWeekday?: number; learners: { name: string; id: string; rate?: number | null; marks: { date: string; status: AttendanceStatus }[] }[] }
  | { kind: 'bars'; unit: string; rows: { name: string; value: number; of?: number }[] }
  | { kind: 'grid'; days: string[]; rows: { name: string; cells: boolean[] }[] }
  | { kind: 'stat'; items: { label: string; value: number }[] }
  | { kind: 'split'; parts: { label: string; value: number; bad?: boolean }[] }

export interface Insight {
  key: string
  schoolId: string | null
  schoolName: string | null
  classId: string | null
  classIds: string[]
  studentId: string | null
  type: string
  severity: InsightSeverity
  score: number
  title: string
  body: string
  theme: InsightTheme
  short: string
  action: string | null
  why: string | null
  evidence: Record<string, unknown> & { confidence?: number; affected?: number; visual?: InsightVisual | null; related?: string[] }
  link: string | null
  periodStart: string | null
  periodEnd: string | null
  asOf: string
  firstSeenAt: string
  updatedAt: string
  status: InsightStatus
  resurfaced: boolean
  statusNote: string | null
  statusBy: string | null
  statusAt: string | null
  /** a class teacher's cut of a finding that covers several classes: read-only */
  shared?: boolean
}

export interface InsightFeed {
  scope: { schoolId: string | null; classId: string | null }
  run: { lastRunAt: string; asOf: string | null; lastError: string | null } | null
  calendarConfigured: boolean
  counts: { open: number; acknowledged: number; dismissed: number; high: number; byTheme: Record<InsightTheme, number> }
  insights: Insight[]
}

export interface Pulse {
  school: { id: string; name: string }
  asOf: string
  mood: 'concern' | 'watch' | 'good'
  headline: string
  kpis: { id: string; label: string; value: number | null; unit: string; delta: number | null; sub?: string; spark: (number | null)[] | null; good: 'up' | 'down' }[]
  weeks: string[]
  counts: { urgent: number; active: number; dismissed: number }
}

export class InsightsUnavailable extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new InsightsUnavailable("Can't reach the server.")
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 403) throw new AccessDenied(data.error ?? 'Not allowed.')
  if (!res.ok) throw new InsightsUnavailable(data.error ?? `Request failed (${res.status}).`)
  return data as T
}

export function getInsights(opts: { schoolId?: string; limit?: number; include?: 'active' | 'dismissed' | 'all' } = {}): Promise<InsightFeed> {
  const q = new URLSearchParams({ limit: String(opts.limit ?? 6) })
  if (opts.schoolId) q.set('schoolId', opts.schoolId)
  if (opts.include) q.set('include', opts.include)
  return call(`/api/insights?${q}`)
}

export const getInsight = (key: string) =>
  call<{ insight: Insight; history: { status: InsightStatus; note: string | null; actor: string; at: string }[] }>(`/api/insights/${encodeURIComponent(key)}`)

export const setInsightStatus = (key: string, status: InsightStatus, note?: string) =>
  call<{ insight: Insight }>(`/api/insights/${encodeURIComponent(key)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, note }),
  })

export function getPulse(schoolId?: string): Promise<Pulse> {
  return call(`/api/insights-pulse${schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : ''}`)
}

// ---------------------------------------------------------------- ask the registers
export interface ExploreMeta {
  questions: { id: string; label: string; params: ('period' | 'line' | 'rate')[]; wholeSchool?: boolean }[]
  periods: { value: string; label: string }[]
  classes: { id: string; name: string }[]
  ownClassOnly: boolean
  defaults: { line: number }
}

export interface Answer {
  id: string
  question: string
  asOf: string
  completeness: number
  headline: string
  how: string
  settings: { period: string; line?: number; rate?: number }
  visual: InsightVisual | null
  table: { columns: string[]; rows: { cells: (string | number)[]; link: string | null }[] } | null
}

const query = (o: Record<string, string | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(o)) if (v) q.set(k, v)
  return q.size ? `?${q}` : ''
}
export const getExplore = (schoolId?: string) => call<ExploreMeta>(`/api/analytics/explore${query({ schoolId })}`)
export const getAnswer = (id: string, o: { schoolId?: string; classId?: string; period?: string; line?: string; rate?: string }) =>
  call<Answer>(`/api/analytics/explore/${encodeURIComponent(id)}${query(o)}`)

export const THEME_LABEL: Record<InsightTheme, string> = { attendance: 'Attendance', learners: 'Learners', data: 'Data quality' }
export const SEVERITY_LABEL: Record<InsightSeverity, string> = { HIGH: 'Act now', MEDIUM: 'Look into', LOW: 'Note' }
export const STATUS_LABEL: Record<InsightStatus, string> = { OPEN: 'Open', ACKNOWLEDGED: 'Being handled', DISMISSED: 'Set aside' }
