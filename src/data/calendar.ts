/*
 * The school calendar (server: /api/calendar). Term dates, holidays and closures tell the
 * analytics which days registers are expected, so it can tell a missing register from a
 * day off. National entries (schoolId null) apply to every school.
 */
import { AccessDenied, type Session } from './api'

export type CalendarKind = 'TERM' | 'HOLIDAY' | 'CLOSURE'

export interface CalendarEntry {
  id: string
  schoolId: string | null
  kind: CalendarKind
  name: string
  startsOn: string
  endsOn: string
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  } catch {
    throw new Error("Can't reach the server.")
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 403) throw new AccessDenied(data.error ?? 'Not allowed.')
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`)
  return data as T
}

/** National entries plus the school in view. */
export async function listCalendar(s: Session) {
  const q = s.role === 'SYSTEM_ADMIN' ? `?schoolId=${encodeURIComponent(s.schoolId)}` : ''
  return (await send<{ entries: CalendarEntry[] }>('GET', `/api/calendar${q}`)).entries
}

export const addCalendarEntry = (e: Omit<CalendarEntry, 'id'>) => send<{ entry: CalendarEntry }>('POST', '/api/calendar', e)
export const removeCalendarEntry = (id: string) => send<{ ok: true }>('DELETE', `/api/calendar/${encodeURIComponent(id)}`)

export interface AnalyticsStatus {
  runs: { scope: string; lastRunAt: string; asOf: string | null; insights: number; lastError: string | null }[]
  pendingDays: number
}
export function analyticsStatus(s: Session) {
  const q = s.role === 'SYSTEM_ADMIN' ? `?schoolId=${encodeURIComponent(s.schoolId)}` : ''
  return send<AnalyticsStatus>('GET', `/api/analytics/status${q}`)
}
export const runAnalytics = () => send<unknown>('POST', '/api/analytics/run', {})

/** Weekdays from a to b inclusive (dates as YYYY-MM-DD). */
export function weekdaysBetween(a: string, b: string) {
  let n = 0
  for (let t = Date.parse(a + 'T00:00:00Z'); t <= Date.parse(b + 'T00:00:00Z'); t += 86_400_000) {
    const wd = new Date(t).getUTCDay()
    if (wd !== 0 && wd !== 6) n++
  }
  return n
}
