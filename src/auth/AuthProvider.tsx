// Implements: FR-09
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { currentUser, signOut as endSession, touch, type AuthUser, type SignOutReason } from './auth'

interface AuthCtx {
  user: AuthUser | null
  /** called by the sign-in page once a sign-in completes */
  signedIn: (u: AuthUser) => void
  signOut: (reason?: SignOutReason) => void
}

const Ctx = createContext<AuthCtx | null>(null)
const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<AuthUser | null>(() => currentUser())

  // Cached query results belong to the previous person: drop them whenever who is signed in changes.
  const signedIn = useCallback(
    (u: AuthUser) => {
      qc.clear()
      setUser(u)
    },
    [qc],
  )
  const signOut = useCallback(
    (reason: SignOutReason = 'USER') => {
      endSession(reason)
      qc.clear()
      setUser(null)
    },
    [qc],
  )

  // Idle and absolute timeouts. Activity only extends a session that is still valid.
  useEffect(() => {
    if (!user) return
    let lastTouch = 0
    const check = () => {
      if (!currentUser()) {
        qc.clear()
        setUser(null)
        return false
      }
      return true
    }
    const onActivity = () => {
      const now = Date.now()
      if (now - lastTouch < 15_000) return
      lastTouch = now
      if (check()) touch()
    }
    const onVisible = () => document.visibilityState === 'visible' && check()
    ACTIVITY.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(check, 20_000)
    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, onActivity))
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [user, qc])

  const value = useMemo(() => ({ user, signedIn, signOut }), [user, signedIn, signOut])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
