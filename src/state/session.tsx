import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getMeta, type Session } from '../data/api'
import { SCHOOLS } from '../data/schools'
import { DEFAULT_RULES, sanitizeRules, type AbsenceRules, type FollowUp } from '../data/rules'
import { useAuth } from './auth'

const THEMES = ['system', 'light', 'dark']

// Browser storage holds only per-viewer conveniences for this prototype (term,
// theme, a draft of the rules). In the real platform rules and follow-up status are
// shared state and belong on the server.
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
  setRules: (r: AbsenceRules) => void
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
  const [rules, setRulesState] = useState<AbsenceRules>(() => sanitizeRules(load('ce.rules', DEFAULT_RULES)))
  const [followUps, setFollowUps] = useState<Record<string, FollowUp>>(() => load('ce.followups', {}))

  useEffect(() => save('ce.prefs', prefs), [prefs])
  useEffect(() => {
    const el = document.documentElement
    if (prefs.theme === 'system') el.removeAttribute('data-theme')
    else el.setAttribute('data-theme', prefs.theme)
  }, [prefs.theme])

  const setRules = useCallback((r: AbsenceRules) => {
    setRulesState(r)
    save('ce.rules', r)
  }, [])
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
        schoolId: user.role === 'SYSTEM_ADMIN' ? prefs.schoolId : (user.schoolId ?? SCHOOLS[0].school_id),
        userSchoolId: user.schoolId,
        termId: prefs.termId,
        teacherClassId: user.classId ?? 'CLS-G5' },
      prefs,
      setTerm: (termId) => setPrefs((p) => ({ ...p, termId })),
      setSchool: (schoolId) => setPrefs((p) => ({ ...p, schoolId })),
      setTheme: (theme) => setPrefs((p) => ({ ...p, theme })),
      rules,
      setRules,
      followUps,
      setFollowUp,
    }),
    [user, prefs, rules, setRules, followUps, setFollowUp],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside SessionProvider')
  return ctx
}
