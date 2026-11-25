/*
 * Browser-side client for the ConnectEd API (server/index.mjs), which keeps accounts,
 * password hashes and sessions in Postgres. The browser holds no credentials: the session
 * is an httpOnly cookie. Every rule here that mirrors the server (canManage, password
 * policy) is only for instant feedback; the server enforces them.
 *
 * In the CSG platform, Cognito replaces this layer; the rest of the app only sees
 * PublicAccount, signIn/signOut and the role.
 */
import { CREATABLE_ROLES } from '../data/roles'
import type { Role } from '../data/types'

export { passwordProblem } from './policy'

export interface PublicAccount {
  id: string
  name: string
  email: string
  role: Role
  /** null for platform-wide accounts (system administrators) */
  schoolId: string | null
  /** class a CLASS_TEACHER is assigned to */
  classId: string | null
  active: boolean
  mustChangePassword: boolean
  createdAt: string
  createdBy: string
  lastLoginAt: string | null
}

export interface AccountEvent {
  at: string
  actor: string
  action: 'CREATED' | 'DISABLED' | 'ENABLED' | 'PASSWORD_RESET' | 'PASSWORD_CHANGED' | 'SIGN_IN_FAILED' | 'LOCKED'
  target: string
}

/** Shown on the sign-in page in development builds only; matches server/seed.mjs. */
export const DEMO_PASSWORD = 'ConnectEd#2026'
export const SCHOOL = { school_id: 'SCH-0001', name: 'Mwangaza Primary School' }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.")
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`)
  return data
}

// ---------------------------------------------------------------- session
export const signIn = (email: string, password: string) =>
  call<{ user: PublicAccount }>('POST', '/api/auth/login', { email, password }).then((r) => r.user)
export const signOut = () => call('POST', '/api/auth/logout', {}).catch(() => undefined)
/** passive checks don't count as activity, so background polling can't keep an idle session alive */
export const currentUser = (passive = false) =>
  call<{ user: PublicAccount }>('GET', `/api/auth/me${passive ? '?passive=1' : ''}`).then((r) => r.user)
export const changePassword = (current: string, next: string) =>
  call<{ user: PublicAccount }>('POST', '/api/auth/change-password', { current, next }).then((r) => r.user)

// ---------------------------------------------------------------- management
export const listAccounts = () => call<{ accounts: PublicAccount[] }>('GET', '/api/accounts').then((r) => r.accounts)
export const listClasses = () => call<{ classes: { classId: string; schoolId: string; name: string }[] }>('GET', '/api/accounts/classes').then((r) => r.classes)
export const listEvents = () => call<{ events: AccountEvent[] }>('GET', '/api/accounts/events').then((r) => r.events)

export function canManage(actor: PublicAccount, target: PublicAccount) {
  return (
    target.id !== actor.id &&
    CREATABLE_ROLES[actor.role].includes(target.role) &&
    (actor.role === 'SYSTEM_ADMIN' || target.schoolId === actor.schoolId)
  )
}

export interface NewAccount {
  name: string
  email: string
  role: Role
  classId: string | null
  /** only used by system administrators; school administrators always create in their own school */
  schoolId?: string
}
export const createAccount = (input: NewAccount) => call<{ account: PublicAccount; password: string }>('POST', '/api/accounts', input)
export const setActive = (id: string, active: boolean) => call('POST', `/api/accounts/${id}/active`, { active })
export const resetPassword = (id: string) => call<{ password: string }>('POST', `/api/accounts/${id}/reset-password`, {}).then((r) => r.password)
