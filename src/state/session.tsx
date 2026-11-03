import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSchoolMeta, type Session } from '../data/api'
import { PILOT_SCHOOL_ID, schoolSpec } from '../data/schools'
import { TERMS } from '../data/synthetic'
import type { AuthUser } from '../auth/auth'
import { DEFAULT_RULES, rulesFor, type AbsenceRules, type FollowUp, type RulesBySchool } from '../data/rules'
import { auditFollowUp, auditRuleChange } from './audit'

// Browser storage holds only per-viewer conveniences for this prototype (term, theme,
// a draft of the rules). Role and class come from the signed-in account. In the real platform rules and follow-up status are
// shared state and belong on the server.
function readRaw(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable: keep working in memory */
  }
}
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

export type Theme = 'system' | 'light' | 'dark'

interface Prefs {
  termId: string
  theme: Theme
  /** the school the Angaza administrator last opened; ignored for school staff */
  schoolId: string | null
}

/** Follow-up status by school, then term, then learner: a flag is followed up per school and per term. */
type FollowUpStore = Record<string, Record<string, Record<string, FollowUp>>>

const CURRENT_TERM = TERMS[TERMS.length - 1].term_id
const isTerm = (id: unknown): id is string => typeof id === 'string' && TERMS.some((t) => t.term_id === id)

/** Saved view settings, with anything stale (a term that no longer exists, an unknown theme) replaced by the default. */
function loadPrefs(): Prefs {
  const raw = readRaw('ce.prefs')
  const p = isObject(raw) ? raw : {}
  return {
    termId: isTerm(p.termId) ? p.termId : CURRENT_TERM,
    theme: p.theme === 'light' || p.theme === 'dark' ? p.theme : 'system',
    schoolId: typeof p.schoolId === 'string' ? p.schoolId : null,
  }
}

/** Rules per school. Older versions kept one browser-wide set; that set belonged to the pilot school, the only one with staff accounts. */
function loadRules(): RulesBySchool {
  const raw = readRaw('ce.rules')
  if (!isObject(raw)) return {}
  if ('windowDays' in raw) return { [PILOT_SCHOOL_ID]: { ...DEFAULT_RULES, ...(raw as Partial<AbsenceRules>) } }
  const out: RulesBySchool = {}
  for (const [id, r] of Object.entries(raw)) if (isObject(r)) out[id] = { ...DEFAULT_RULES, ...(r as Partial<AbsenceRules>) }
  return out
}

/** Follow-ups per school and term. Older versions keyed them by learner only; those were made at the pilot school in the current term. */
function loadFollowUps(): FollowUpStore {
  const raw = readRaw('ce.followups')
  if (!isObject(raw)) return {}
  const values = Object.values(raw)
  if (values.length > 0 && values.every((v) => typeof v === 'string')) {
    return { [PILOT_SCHOOL_ID]: { [CURRENT_TERM]: raw as Record<string, FollowUp> } }
  }
  return raw as FollowUpStore
}

interface Ctx {
  session: Session
  prefs: Prefs
  setTerm: (t: string) => void
  setTheme: (t: Theme) => void
  /** Angaza administrator only: switch the school every page shows */
  setSchool: (schoolId: string) => void
  /** reference data of the school being viewed */
  schoolMeta: ReturnType<typeof getSchoolMeta>
  /** absence rules of the school being viewed */
  rules: AbsenceRules
  setRules: (r: AbsenceRules) => void
  /** every school's saved rules, for the network map */
  rulesBySchool: RulesBySchool
  /** follow-up status for the school and term being viewed */
  followUps: Record<string, FollowUp>
  setFollowUp: (studentId: string, f: FollowUp) => void
  /** counsellors always work from the current risk list, so they cannot pick another term */
  termLocked: boolean
}

const SessionContext = createContext<Ctx | null>(null)

export function SessionProvider({ user, children }: { user: AuthUser; children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [rulesBySchool, setRulesBySchool] = useState<RulesBySchool>(loadRules)
  const [followUpStore, setFollowUpStore] = useState<FollowUpStore>(loadFollowUps)

  useEffect(() => save('ce.prefs', prefs), [prefs])
  useEffect(() => {
    const el = document.documentElement
    if (prefs.theme === 'system') el.removeAttribute('data-theme')
    else el.setAttribute('data-theme', prefs.theme)
  }, [prefs.theme])

  // Staff always see their own school. The administrator sees the one they picked, if it still exists.
  const schoolId =
    user.role === 'ADMIN' && prefs.schoolId && schoolSpec(prefs.schoolId) ? prefs.schoolId : user.schoolId
  const termLocked = user.role === 'COUNSELLOR'
  const termId = termLocked ? CURRENT_TERM : prefs.termId
  const rules = rulesFor(rulesBySchool, schoolId)
  const followUps = useMemo(() => followUpStore[schoolId]?.[termId] ?? {}, [followUpStore, schoolId, termId])

  const setRules = useCallback(
    (r: AbsenceRules) => {
      auditRuleChange(schoolId, rules, r)
      const next = { ...rulesBySchool, [schoolId]: r }
      setRulesBySchool(next)
      save('ce.rules', next)
    },
    [schoolId, rules, rulesBySchool],
  )

  const setFollowUp = useCallback(
    (id: string, f: FollowUp) => {
      auditFollowUp(schoolId, id, followUps[id] ?? 'NEW', f)
      const school = followUpStore[schoolId] ?? {}
      const next = { ...followUpStore, [schoolId]: { ...school, [termId]: { ...followUps, [id]: f } } }
      setFollowUpStore(next)
      save('ce.followups', next)
    },
    [schoolId, termId, followUps, followUpStore],
  )

  const value = useMemo<Ctx>(() => {
    const session: Session = {
      role: user.role,
      termId,
      teacherClassId: user.classId ?? '',
      schoolId,
      homeSchoolId: user.schoolId,
    }
    return {
      session,
      prefs: { ...prefs, termId },
      setTerm: (t) => setPrefs((p) => ({ ...p, termId: isTerm(t) ? t : CURRENT_TERM })),
      setTheme: (theme) => setPrefs((p) => ({ ...p, theme })),
      setSchool: (id) => setPrefs((p) => ({ ...p, schoolId: id })),
      schoolMeta: getSchoolMeta(session),
      rules,
      setRules,
      rulesBySchool,
      followUps,
      setFollowUp,
      termLocked,
    }
  }, [user, prefs, termId, schoolId, rules, setRules, rulesBySchool, followUps, setFollowUp, termLocked])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside SessionProvider')
  return ctx
}
