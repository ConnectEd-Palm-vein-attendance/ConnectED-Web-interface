import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '../data/api'
import { DEFAULT_RULES, type AbsenceRules, type FollowUp } from '../data/rules'
import type { Role } from '../data/types'

// Browser storage holds only per-viewer conveniences for this prototype (chosen role,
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
  role: Role
  termId: string
  theme: Theme
}

interface Ctx {
  session: Session
  prefs: Prefs
  setRole: (r: Role) => void
  setTerm: (t: string) => void
  setTheme: (t: Theme) => void
  rules: AbsenceRules
  setRules: (r: AbsenceRules) => void
  followUps: Record<string, FollowUp>
  setFollowUp: (studentId: string, f: FollowUp) => void
}

const SessionContext = createContext<Ctx | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(() =>
    load<Prefs>('ce.prefs', { role: 'HEAD_TEACHER', termId: 'T3-2026', theme: 'system' }),
  )
  const [rules, setRulesState] = useState<AbsenceRules>(() => load('ce.rules', DEFAULT_RULES))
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
      session: { role: prefs.role, termId: prefs.termId, teacherClassId: 'CLS-G5' },
      prefs,
      setRole: (role) => setPrefs((p) => ({ ...p, role })),
      setTerm: (termId) => setPrefs((p) => ({ ...p, termId })),
      setTheme: (theme) => setPrefs((p) => ({ ...p, theme })),
      rules,
      setRules,
      followUps,
      setFollowUp,
    }),
    [prefs, rules, setRules, followUps, setFollowUp],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside SessionProvider')
  return ctx
}
