// Implements: FR-09, FR-10
/*
 * Prototype stand-in for the CSG Cognito user pool. It follows the same steps the real
 * Amplify Auth flow will (sign in → NEW_PASSWORD_REQUIRED for a temporary password →
 * session; admin reset; lockout), so the screens stay the same when Cognito replaces it.
 *
 * Limits, stated plainly: everything runs in the browser. The account list ships in the
 * bundle as salted hashes, and passwords people choose are stored in this browser's
 * localStorage. That is enough to keep each role to its own pages on synthetic data. It
 * is not security for real learner data; that needs Cognito (CSG) and server-side checks.
 */
import type { AuditEvent, Role } from '../data/types'
import { toEatIso } from '../data/synthetic'
import { ACCOUNTS, ITERATIONS } from './accounts.generated'
import { pbkdf2, randomHex, sameHex } from './hash'

export interface AccountSeed {
  email: string
  name: string
  title: string
  role: Role
  staff_id: string
  class_id: string | null
  school_id: string
  salt: string
  hash: string
}

export interface AuthUser {
  email: string
  name: string
  title: string
  role: Role
  staffId: string
  /** the class a class teacher is assigned to */
  classId: string | null
  schoolId: string
}

export const POLICY = {
  minLength: 12,
  maxFailures: 5,
  lockMinutes: 15,
  idleMinutes: 30,
  maxHours: 8,
  /** how long the "choose a new password" step stays open after a temporary-password sign-in */
  challengeMinutes: 3,
}

// ---------------------------------------------------------------- storage
const KEY = {
  passwords: 'ce.auth.passwords', // localStorage: passwords people chose
  locks: 'ce.auth.locks', // localStorage: failed attempts and lockouts
  lastSignIn: 'ce.auth.last', // localStorage
  events: 'ce.auth.events', // localStorage: auth audit trail
  session: 'ce.auth.session', // sessionStorage: ends when the tab closes
  notice: 'ce.auth.notice', // sessionStorage: message for the sign-in page
}
type Store = 'local' | 'session'
function read<T>(store: Store, key: string, fallback: T): T {
  try {
    const raw = (store === 'local' ? localStorage : sessionStorage).getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function write(store: Store, key: string, value: unknown) {
  try {
    const s = store === 'local' ? localStorage : sessionStorage
    if (value === null) s.removeItem(key)
    else s.setItem(key, JSON.stringify(value))
  } catch {
    /* storage blocked: the flow still works for this page load */
  }
}

interface ChosenPassword {
  salt: string
  hash: string
  changedAt: string
}
interface Lock {
  failures: number
  until: number | null
}
interface StoredSession {
  email: string
  issuedAt: number
  lastActive: number
}

const passwords = () => read<Record<string, ChosenPassword>>('local', KEY.passwords, {})
const locks = () => read<Record<string, Lock>>('local', KEY.locks, {})
const accountFor = (email: string) => ACCOUNTS.find((a) => a.email === email)
const normalise = (email: string) => email.trim().toLowerCase()

function toUser(a: AccountSeed): AuthUser {
  return { email: a.email, name: a.name, title: a.title, role: a.role, staffId: a.staff_id, classId: a.class_id, schoolId: a.school_id }
}

// ---------------------------------------------------------------- audit trail
let eventsVersion = 0
export const authEventsVersion = () => eventsVersion
export function authEvents(): AuditEvent[] {
  return read<AuditEvent[]>('local', KEY.events, [])
}
function log(action: AuditEvent['action'], target: string, detail: string, actor?: { name: string; role: Role | 'SYSTEM' }, schoolId?: string) {
  const ev: AuditEvent = {
    id: `AUTH-${randomHex(6)}`,
    at: toEatIso(Date.now()),
    actor: actor?.name ?? 'Sign-in service',
    role: actor?.role ?? 'SYSTEM',
    action,
    target,
    detail,
    ...(schoolId ? { school_id: schoolId } : {}),
  }
  write('local', KEY.events, [ev, ...authEvents()].slice(0, 500))
  eventsVersion++
}

/**
 * Records a non-sign-in action (rule change, follow-up, refused request) in the same live
 * trail, with the signed-in user as the actor. `role` is used when no one is signed in;
 * `schoolId` is the school whose audit log the entry belongs to.
 * A refusal repeated within a minute (e.g. a page refetching) is recorded once.
 */
export function recordAudit(action: AuditEvent['action'], target: string, detail: string, opts: { role?: Role; schoolId?: string } = {}) {
  const s = read<StoredSession | null>('session', KEY.session, null)
  const a = s ? accountFor(s.email) : undefined
  if (action === 'ACCESS_DENIED') {
    const last = authEvents()[0]
    const actorName = a?.name ?? 'Unknown user'
    if (last && last.action === action && last.target === target && last.actor === actorName && Date.now() - Date.parse(last.at) < 60_000) return
  }
  log(action, target, detail, a ?? { name: 'Unknown user', role: opts.role ?? 'SYSTEM' }, opts.schoolId)
}

// ---------------------------------------------------------------- password rules
export interface RuleCheck {
  label: string
  ok: boolean
}
/** Words a password must not contain: parts of the person's email (before and after the @) and of their name, 3+ letters. */
function personalWords(emailRaw: string) {
  const email = normalise(emailRaw)
  const [local, domain = ''] = email.split('@')
  const name = accountFor(email)?.name.toLowerCase() ?? ''
  return [...local.split(/[^a-z0-9]+/), domain.split('.')[0], ...name.split(/[^a-z]+/)].filter((p) => p.length >= 3)
}

export function checkNewPassword(pw: string, confirm: string, email: string): RuleCheck[] {
  const words = personalWords(email)
  const lower = pw.toLowerCase()
  return [
    // Spaces are allowed (pass phrases) but don't count towards the length.
    { label: `At least ${POLICY.minLength} characters, not counting spaces`, ok: pw.replace(/\s/g, '').length >= POLICY.minLength },
    { label: 'Contains a letter and a number', ok: /[a-z]/i.test(pw) && /\d/.test(pw) },
    { label: 'Does not contain your name or email', ok: pw.length > 0 && !words.some((p) => lower.includes(p)) },
    { label: 'Both entries match', ok: pw.length > 0 && pw === confirm },
  ]
}

// ---------------------------------------------------------------- sign in
export interface Challenge {
  email: string
  token: string
  expires: number
}
export type SignInResult =
  | { status: 'SIGNED_IN'; user: AuthUser }
  | { status: 'NEW_PASSWORD_REQUIRED'; challenge: Challenge; user: AuthUser }
  | { status: 'FAILED'; message: string }
  | { status: 'LOCKED'; message: string }

const openChallenges = new Map<string, Challenge>()
const GENERIC = 'Email or password is incorrect.'

function lockMessage(until: number) {
  const mins = Math.max(1, Math.ceil((until - Date.now()) / 60_000))
  return `Too many wrong passwords. This account is locked for ${mins} more minute${mins === 1 ? '' : 's'}, or until an administrator unlocks it.`
}

async function verify(a: AccountSeed, password: string) {
  const chosen = passwords()[a.email]
  const salt = chosen?.salt ?? a.salt
  const hash = await pbkdf2(password, salt, ITERATIONS)
  return sameHex(hash, chosen?.hash ?? a.hash)
}

/** Same cost as checking a real password, for answers that don't need one. */
const dummyHash = (password: string) => pbkdf2(password, '00'.repeat(16), ITERATIONS)

export async function signIn(emailRaw: string, password: string): Promise<SignInResult> {
  const email = normalise(emailRaw)
  const a = accountFor(email)
  // Unknown emails are counted and locked exactly like real ones, and every answer costs one
  // hash, so neither the messages nor the response time reveal which emails have accounts.
  const lock = locks()[email]
  if (lock?.until && lock.until > Date.now()) {
    await dummyHash(password)
    log('SIGN_IN_FAILED', email || '(blank)', 'Attempt while the account is locked')
    return { status: 'LOCKED', message: lockMessage(lock.until) }
  }

  const ok = a ? await verify(a, password) : (await dummyHash(password), false)

  if (!a || !ok) {
    log('SIGN_IN_FAILED', email || '(blank)', a ? 'Wrong password' : 'No account with this email')
    const failures = (lock?.until ? 0 : (lock?.failures ?? 0)) + 1
    const all = locks()
    if (failures >= POLICY.maxFailures) {
      const until = Date.now() + POLICY.lockMinutes * 60_000
      all[email] = { failures, until }
      write('local', KEY.locks, all)
      log('ACCOUNT_LOCKED', email || '(blank)', `${failures} wrong passwords in a row; locked for ${POLICY.lockMinutes} minutes${a ? '' : ' (no account with this email)'}`)
      return { status: 'LOCKED', message: lockMessage(until) }
    }
    all[email] = { failures, until: null }
    write('local', KEY.locks, all)
    const left = POLICY.maxFailures - failures
    return { status: 'FAILED', message: left <= 2 ? `${GENERIC} ${left} attempt${left === 1 ? '' : 's'} left before the account is locked.` : GENERIC }
  }

  const all = locks()
  delete all[email]
  write('local', KEY.locks, all)

  if (!passwords()[email]) {
    const challenge = { email, token: randomHex(16), expires: Date.now() + POLICY.challengeMinutes * 60_000 }
    openChallenges.set(challenge.token, challenge)
    return { status: 'NEW_PASSWORD_REQUIRED', challenge, user: toUser(a) }
  }
  return { status: 'SIGNED_IN', user: startSession(a) }
}

/** Second step after a temporary-password sign-in (Cognito NEW_PASSWORD_REQUIRED). */
export async function completeNewPassword(challenge: Challenge, pw: string, confirm: string): Promise<SignInResult> {
  const open = openChallenges.get(challenge.token)
  const a = accountFor(challenge.email)
  if (!open || !a || open.expires < Date.now()) {
    openChallenges.delete(challenge.token)
    return { status: 'FAILED', message: 'This step timed out. Sign in again with your temporary password.' }
  }
  const problem = await passwordProblem(a, pw, confirm)
  if (problem) return { status: 'FAILED', message: problem }
  await savePassword(a, pw)
  openChallenges.delete(challenge.token)
  log('PASSWORD_CHANGED', a.email, 'Temporary password replaced at first sign-in', a)
  return { status: 'SIGNED_IN', user: startSession(a) }
}

/**
 * Change password from the account page. Wrong current passwords count towards the same
 * lockout as sign-in, so a session left open can't be used to guess the password: on the
 * last allowed failure the account locks and the caller must sign the person out.
 */
export async function changePassword(
  user: AuthUser,
  current: string,
  pw: string,
  confirm: string,
): Promise<{ message: string; locked: boolean } | null> {
  const a = accountFor(user.email)
  if (!a) return { message: 'Account not found.', locked: false }
  const all = locks()
  if (!(await verify(a, current))) {
    const prev = all[a.email]
    const failures = (prev?.until ? 0 : (prev?.failures ?? 0)) + 1
    log('SIGN_IN_FAILED', a.email, 'Wrong current password on the account page', a)
    if (failures >= POLICY.maxFailures) {
      all[a.email] = { failures, until: Date.now() + POLICY.lockMinutes * 60_000 }
      write('local', KEY.locks, all)
      log('ACCOUNT_LOCKED', a.email, `${failures} wrong passwords in a row (account page); locked for ${POLICY.lockMinutes} minutes`)
      return { message: REASON_TEXT.LOCKED, locked: true }
    }
    all[a.email] = { failures, until: null }
    write('local', KEY.locks, all)
    const left = POLICY.maxFailures - failures
    return { message: `Your current password is incorrect.${left <= 2 ? ` ${left} attempt${left === 1 ? '' : 's'} left before the account is locked.` : ''}`, locked: false }
  }
  delete all[a.email]
  write('local', KEY.locks, all)
  const problem = await passwordProblem(a, pw, confirm)
  if (problem) return { message: problem, locked: false }
  await savePassword(a, pw)
  log('PASSWORD_CHANGED', a.email, 'Password changed from the account page', a)
  return null
}

async function passwordProblem(a: AccountSeed, pw: string, confirm: string) {
  const failed = checkNewPassword(pw, confirm, a.email).find((r) => !r.ok)
  if (failed) return `Choose a different password: ${failed.label.toLowerCase()}.`
  if (await verify(a, pw)) return 'Choose a password you have not used for this account.'
  if (sameHex(await pbkdf2(pw, a.salt, ITERATIONS), a.hash)) return 'Choose a password that is not your temporary password.'
  return null
}

async function savePassword(a: AccountSeed, pw: string) {
  const salt = randomHex(16)
  const all = passwords()
  all[a.email] = { salt, hash: await pbkdf2(pw, salt, ITERATIONS), changedAt: toEatIso(Date.now()) }
  write('local', KEY.passwords, all)
}

// ---------------------------------------------------------------- session
function startSession(a: AccountSeed): AuthUser {
  const now = Date.now()
  write('session', KEY.session, { email: a.email, issuedAt: now, lastActive: now } satisfies StoredSession)
  write('session', KEY.notice, null)
  write('local', KEY.lastSignIn, { ...read<Record<string, string>>('local', KEY.lastSignIn, {}), [a.email]: toEatIso(now) })
  log('SIGNED_IN', a.email, 'Signed in to the analytics dashboard', a)
  return toUser(a)
}

export type SignOutReason = 'USER' | 'IDLE' | 'EXPIRED' | 'LOCKED'
const REASON_TEXT: Record<SignOutReason, string> = {
  USER: 'You have signed out.',
  IDLE: `You were signed out after ${POLICY.idleMinutes} minutes without activity.`,
  EXPIRED: `Your session reached its ${POLICY.maxHours}-hour limit. Please sign in again.`,
  LOCKED: `Too many wrong passwords. This account is locked for ${POLICY.lockMinutes} minutes, or until an administrator unlocks it.`,
}

export function signOut(reason: SignOutReason = 'USER') {
  const s = read<StoredSession | null>('session', KEY.session, null)
  const a = s && accountFor(s.email)
  const what = { USER: 'Signed out', IDLE: 'Signed out automatically (inactive)', EXPIRED: 'Session expired', LOCKED: 'Signed out: account locked' }[reason]
  if (a) log('SIGNED_OUT', a.email, what, a)
  write('session', KEY.session, null)
  write('session', KEY.notice, REASON_TEXT[reason])
}

/** The signed-in user, or null. Ends the session first if it has run past its limits. */
export function currentUser(): AuthUser | null {
  const s = read<StoredSession | null>('session', KEY.session, null)
  if (!s) return null
  const a = accountFor(s.email)
  const now = Date.now()
  if (!a) {
    write('session', KEY.session, null)
    return null
  }
  if (now - s.issuedAt > POLICY.maxHours * 3_600_000) {
    signOut('EXPIRED')
    return null
  }
  if (now - s.lastActive > POLICY.idleMinutes * 60_000) {
    signOut('IDLE')
    return null
  }
  return toUser(a)
}

export function touch() {
  const s = read<StoredSession | null>('session', KEY.session, null)
  if (s) write('session', KEY.session, { ...s, lastActive: Date.now() })
}

/** Message for the sign-in page saying why the user was signed out; cleared at the next sign-in. */
export const signOutNotice = () => read<string | null>('session', KEY.notice, null)

// ---------------------------------------------------------------- administration
export type AccountStatus = 'TEMPORARY_PASSWORD' | 'ACTIVE' | 'LOCKED'
export interface AccountRow extends AuthUser {
  status: AccountStatus
  failures: number
  lockedUntil: number | null
  lastSignIn: string | null
  passwordChangedAt: string | null
}

export function listAccounts(admin: AuthUser): AccountRow[] {
  if (admin.role !== 'ADMIN') throw new Error('Only administrators can manage accounts.')
  const pw = passwords()
  const lk = locks()
  const last = read<Record<string, string>>('local', KEY.lastSignIn, {})
  return ACCOUNTS.map((a) => {
    const l = lk[a.email]
    const locked = !!l?.until && l.until > Date.now()
    return {
      ...toUser(a),
      status: locked ? 'LOCKED' : pw[a.email] ? 'ACTIVE' : 'TEMPORARY_PASSWORD',
      failures: l?.until && !locked ? 0 : (l?.failures ?? 0),
      lockedUntil: locked ? l!.until : null,
      lastSignIn: last[a.email] ?? null,
      passwordChangedAt: pw[a.email]?.changedAt ?? null,
    }
  })
}

/** Like Cognito AdminResetUserPassword: the person must sign in with the issued temporary password and choose a new one. */
export function adminResetPassword(admin: AuthUser, email: string) {
  if (admin.role !== 'ADMIN') throw new Error('Only administrators can reset passwords.')
  const pw = passwords()
  delete pw[email]
  write('local', KEY.passwords, pw)
  const lk = locks()
  delete lk[email]
  write('local', KEY.locks, lk)
  log('PASSWORD_RESET', email, 'Reset to the issued temporary password; a new password is required at next sign-in', admin)
}

export function adminUnlock(admin: AuthUser, email: string) {
  if (admin.role !== 'ADMIN') throw new Error('Only administrators can unlock accounts.')
  const lk = locks()
  delete lk[email]
  write('local', KEY.locks, lk)
  log('ACCOUNT_UNLOCKED', email, 'Unlocked by an administrator', admin)
}

/**
 * Development-only escape hatch on the sign-in page: forget every password chosen in this
 * browser. It also clears lockouts, so it does nothing in a production build; there, an
 * administrator unlocks or resets accounts from User accounts.
 */
export const canResetThisBrowser = import.meta.env.DEV
export function resetThisBrowser() {
  if (!canResetThisBrowser) return
  for (const k of [KEY.passwords, KEY.locks, KEY.lastSignIn]) write('local', k, null)
  write('session', KEY.session, null)
  log('PASSWORD_RESET', 'all accounts', 'Test accounts reset in this browser from the sign-in page')
}
