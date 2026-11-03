import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as api from '../auth/accounts'
import type { PublicAccount } from '../auth/accounts'

const POLL_MS = 60_000

interface Ctx {
  user: PublicAccount | null
  /** false until the first session check has finished */
  ready: boolean
  /** why the last session ended, shown once on the sign-in page */
  notice: string | null
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => void
  changeOwnPassword: (current: string, next: string) => Promise<void>
  /** re-read the signed-in account after an admin action */
  refresh: () => void
}

const AuthContext = createContext<Ctx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicAccount | null>(null)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const userRef = useRef(user)
  userRef.current = user

  // Restore an existing session (the cookie is httpOnly, so ask the server).
  useEffect(() => {
    let live = true
    api
      .currentUser()
      .then((u) => live && setUser(u))
      .catch((e: api.ApiError) => {
        if (live && e.status !== 401) setNotice(e.message)
      })
      .finally(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [])

  const end = useCallback((why: string | null) => {
    setUser(null)
    setNotice(why)
  }, [])

  // While signed in: report user activity (keeps the 30-minute idle clock honest) and
  // poll passively so a disabled account or expired session is noticed within a minute.
  useEffect(() => {
    if (!user) return
    const check = (passive: boolean) =>
      api
        .currentUser(passive)
        .then((fresh) => setUser(fresh))
        .catch((e: api.ApiError) => {
          if (e.status === 401) end('Your session ended. Sign in again.')
        })
    let lastTouch = Date.now()
    const touch = () => {
      if (Date.now() - lastTouch > POLL_MS) {
        lastTouch = Date.now()
        check(false)
      }
    }
    const events = ['pointerdown', 'keydown'] as const
    events.forEach((e) => window.addEventListener(e, touch))
    const timer = setInterval(() => check(true), POLL_MS)
    const onFocus = () => check(true)
    window.addEventListener('focus', onFocus)
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch))
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [user?.id, end]) // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const u = await api.signIn(email, password)
      setNotice(null)
      setUser(u)
      return null
    } catch (e) {
      return (e as Error).message
    }
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      user,
      ready,
      notice,
      signIn,
      signOut: () => {
        void api.signOut()
        end(null)
      },
      changeOwnPassword: async (current, next) => {
        setUser(await api.changePassword(current, next))
      },
      refresh: () => {
        api
          .currentUser(true)
          .then(setUser)
          .catch((e: api.ApiError) => e.status === 401 && end('Your session ended. Sign in again.'))
      },
    }),
    [user, ready, notice, signIn, end],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
