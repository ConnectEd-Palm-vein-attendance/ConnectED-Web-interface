import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getMeta, type Session } from '../data/api'
import { SCHOOLS } from '../data/schools'
import { DEFAULT_RULES, sanitizeRules, type AbsenceRules, type FollowUp } from '../data/rules'
import { useAuth } from './auth'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getServerRules, putServerRules } from '../data/live'

const THEMES = ['system', 'light', 'dark']

// Browser storage holds only per-viewer conveniences (term, theme, follow-up status). The
// absence rules are shared per school and live on the server; the browser copy is only a
// fallback for when the API can't be reached (the dashboard running on demo data alone).
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable: keep working in memory */
  }
}

export type Theme = 'system' | 'light' | 'dark'

interface Prefs {
  /** only used by system administrators, who can view any school */
  schoolId: string
  termId: string
  theme: Theme
}

interface Ctx {
  session: Session
  prefs: Prefs
  setTerm: (t: string) => void
  setSchool: (id: string) => void
  setTheme: (t: Theme) => void
  rules: AbsenceRules
  /** saves to the server for the school in view (falls back to this browser if there is no server) */
  setRules: (r: AbsenceRules) => Promise<void>
  /** who last changed the school's rules, when they come from the server */
  rulesInfo: { loading: boolean; shared: boolean; isDefault: boolean; updatedBy: string | null; updatedAt: string | null }
  followUps: Record<string, FollowUp>
  setFollowUp: (studentId: string, f: FollowUp) => void
}

const SessionContext = createContext<Ctx | null>(null)

/** Must render inside a signed-in area: the session is the signed-in account plus view prefs. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (!user) throw new Error('SessionProvider needs a signed-in user')
  const [prefs, setPrefs] = useState<Prefs>(() => {
    const p = load<Prefs>('ce.prefs', { schoolId: SCHOOLS[0].school_id, termId: 'T3-2026', theme: 'system' })
    return {
      schoolId: SCHOOLS.some((x) => x.school_id === p.schoolId) ? p.schoolId : SCHOOLS[0].school_id,
      termId: getMeta().terms.some((t) => t.term_id === p.termId) ? p.termId : 'T3-2026',
      theme: THEMES.includes(p.theme) ? p.theme : 'system',
    }
  })
  const [localRules, setLocalRules] = useState<AbsenceRules>(() => sanitizeRules(load('ce.rules', DEFAULT_RULES)))
  const qc = useQueryClient()
  const schoolId = user.role === 'SYSTEM_ADMIN' ? prefs.schoolId : (user.schoolId ?? SCHOOLS[0].school_id)
  const base = { role: user.role, schoolId, userSchoolId: user.schoolId, termId: prefs.termId, teacherClassId: user.classId ?? 'CLS-G5' }
  const server = useQuery({
    queryKey: ['rules', schoolId],
    queryFn: () => getServerRules(base),
    retry: false,
    staleTime: 60_000,
  })
  const rules = useMemo(() => (server.data ? sanitizeRules(server.data.rules) : localRules), [server.data, localRules])
  const [followUps, setFollowUps] = useState<Record<string, FollowUp>>(() => load('ce.followups', {}))

  useEffect(() => save('ce.prefs', prefs), [prefs])
  useEffect(() => {
    const el = document.documentElement
    if (prefs.theme === 'system') el.removeAttribute('data-theme')
    else el.setAttribute('data-theme', prefs.theme)
  }, [prefs.theme])

  const serverOk = Boolean(server.data)
  const setRules = useCallback(
    async (r: AbsenceRules) => {
      if (serverOk) {
        await putServerRules({ role: user.role, schoolId, userSchoolId: user.schoolId, termId: '', teacherClassId: '' }, r)
        // flags, insights and the live pages all depend on the rules
        await qc.invalidateQueries()
        return
      }
      setLocalRules(r)
      save('ce.rules', r)
    },
    [serverOk, qc, user.role, user.schoolId, schoolId],
  )
  const setFollowUp = useCallback((id: string, f: FollowUp) => {
    setFollowUps((prev) => {
      const next = { ...prev, [id]: f }
      save('ce.followups', next)
      return next
    })
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      session: {
        role: user.role,
        schoolId,
        userSchoolId: user.schoolId,
        termId: prefs.termId,
        teacherClassId: user.classId ?? 'CLS-G5' },
      prefs,
      setTerm: (termId) => setPrefs((p) => ({ ...p, termId })),
      setSchool: (schoolId) => setPrefs((p) => ({ ...p, schoolId })),
      setTheme: (theme) => setPrefs((p) => ({ ...p, theme })),
      rules,
      setRules,
      rulesInfo: {
        loading: server.isPending,
        shared: serverOk,
        isDefault: server.data?.isDefault ?? true,
        updatedBy: server.data?.updatedBy ?? null,
        updatedAt: server.data?.updatedAt ?? null,
      },
      followUps,
      setFollowUp,
    }),
    [user, prefs, schoolId, rules, setRules, server.data, server.isPending, serverOk, followUps, setFollowUp],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside SessionProvider')
  return ctx
}
