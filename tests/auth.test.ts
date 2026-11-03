// Tests: FR-09, FR-10 (report test cases TC-11, TC-12 and the sign-in part of TC-15).
// Uses a fixture account with a generated password instead of the issued test accounts,
// so no real temporary password is needed or stored.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const FIXTURE = vi.hoisted(() => ({
  email: 'fixture.head@school.example',
  temp: `Temp-${Math.random().toString(36).slice(2, 10)}-2026`,
  iterations: 1000,
}))

vi.mock('../src/auth/accounts.generated', async () => {
  const { pbkdf2, randomHex } = await import('../src/auth/hash')
  const salt = randomHex(16)
  return {
    ISSUED: '2026-11-03',
    ITERATIONS: FIXTURE.iterations,
    ACCOUNTS: [
      {
        email: FIXTURE.email,
        name: 'Fixture Head',
        title: 'Head teacher',
        role: 'HEAD_TEACHER',
        staff_id: 'STAFF-FIX',
        class_id: null,
        school_id: 'SCH-0001',
        salt,
        hash: await pbkdf2(FIXTURE.temp, salt, FIXTURE.iterations),
      },
    ],
  }
})

const auth = await import('../src/auth/auth')

const NEW_PASSWORD = 'Riverbank7Lantern'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('TC-11 lockout after repeated wrong passwords', () => {
  it('locks the account after 5 failures for 15 minutes, even for the right password', async () => {
    for (let i = 1; i <= 4; i++) {
      const r = await auth.signIn(FIXTURE.email, 'wrong-password-1')
      expect(r.status).toBe('FAILED')
    }
    const fifth = await auth.signIn(FIXTURE.email, 'wrong-password-1')
    expect(fifth.status).toBe('LOCKED')
    const right = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    expect(right.status).toBe('LOCKED')

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 16 * 60_000)
    const later = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    expect(later.status).toBe('NEW_PASSWORD_REQUIRED')
  })

  it('gives the same message for an unknown email and a wrong password', async () => {
    const unknown = await auth.signIn('nobody@school.example', 'whatever-123')
    const wrong = await auth.signIn(FIXTURE.email, 'whatever-123')
    expect(unknown.status).toBe('FAILED')
    expect(wrong.status).toBe('FAILED')
    if (unknown.status === 'FAILED' && wrong.status === 'FAILED') expect(unknown.message).toBe(wrong.message)
  })

  it('answers repeated attempts the same way for an unknown email and a real one, lockout included', async () => {
    const answers = async (email: string) => {
      const out: string[] = []
      for (let i = 0; i < 6; i++) {
        const r = await auth.signIn(email, 'wrong-password-1')
        out.push(`${r.status}: ${'message' in r ? r.message : ''}`)
      }
      return out
    }
    const real = await answers(FIXTURE.email)
    const unknown = await answers('nobody@school.example')
    expect(unknown).toEqual(real)
    expect(real[4].startsWith('LOCKED')).toBe(true)
  })
})

describe('TC-12 first sign-in requires a new password that meets the policy', () => {
  it('refuses weak passwords, accepts a valid one, then retires the temporary password', async () => {
    const first = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    expect(first.status).toBe('NEW_PASSWORD_REQUIRED')
    if (first.status !== 'NEW_PASSWORD_REQUIRED') return

    const short = await auth.completeNewPassword(first.challenge, 'Short123', 'Short123')
    expect(short.status).toBe('FAILED')
    const noDigit = await auth.completeNewPassword(first.challenge, 'NoDigitsHereAtAll', 'NoDigitsHereAtAll')
    expect(noDigit.status).toBe('FAILED')
    const hasName = await auth.completeNewPassword(first.challenge, 'fixture2026Garden', 'fixture2026Garden')
    expect(hasName.status).toBe('FAILED')

    const ok = await auth.completeNewPassword(first.challenge, NEW_PASSWORD, NEW_PASSWORD)
    expect(ok.status).toBe('SIGNED_IN')

    auth.signOut()
    expect((await auth.signIn(FIXTURE.email, FIXTURE.temp)).status).toBe('FAILED')
    expect((await auth.signIn(FIXTURE.email, NEW_PASSWORD)).status).toBe('SIGNED_IN')
  })

  it('ends the session after 30 minutes without activity', async () => {
    const first = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    if (first.status !== 'NEW_PASSWORD_REQUIRED') throw new Error(first.status)
    await auth.completeNewPassword(first.challenge, NEW_PASSWORD, NEW_PASSWORD)
    expect(auth.currentUser()?.email).toBe(FIXTURE.email)

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 31 * 60_000)
    expect(auth.currentUser()).toBeNull()
  })
})

describe('password rules and the account page', () => {
  const signedInWithNewPassword = async () => {
    const first = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    if (first.status !== 'NEW_PASSWORD_REQUIRED') throw new Error(first.status)
    const done = await auth.completeNewPassword(first.challenge, NEW_PASSWORD, NEW_PASSWORD)
    if (done.status !== 'SIGNED_IN') throw new Error(done.status)
    return done.user
  }
  const failing = (pw: string) => auth.checkNewPassword(pw, pw, FIXTURE.email).filter((r) => !r.ok).map((r) => r.label)

  it('does not count spaces towards the length', () => {
    expect(failing('ab cd ef gh 1 2')).toEqual([expect.stringMatching(/^At least 12 characters/)])
    expect(failing('maple 7 river stone')).toEqual([])
  })

  it("refuses the person's name and email domain, not just the email", () => {
    expect(failing('Headwaters2026x')).toEqual(['Does not contain your name or email'])
    expect(failing('myschool2026garden')).toEqual(['Does not contain your name or email'])
  })

  it('locks the account after 5 wrong current passwords on the account page', async () => {
    const user = await signedInWithNewPassword()
    for (let i = 1; i <= 4; i++) {
      const r = await auth.changePassword(user, 'not-my-password-1', 'Copperfield88Dawn', 'Copperfield88Dawn')
      expect(r).toMatchObject({ locked: false })
    }
    const fifth = await auth.changePassword(user, 'not-my-password-1', 'Copperfield88Dawn', 'Copperfield88Dawn')
    expect(fifth).toMatchObject({ locked: true })
    expect((await auth.signIn(FIXTURE.email, NEW_PASSWORD)).status).toBe('LOCKED')
    expect(auth.authEvents().map((e) => e.action)).toContain('ACCOUNT_LOCKED')
  })

  it('clears earlier wrong guesses once the right current password is given', async () => {
    const user = await signedInWithNewPassword()
    for (let i = 0; i < 4; i++) await auth.changePassword(user, 'not-my-password-1', 'x', 'x')
    expect(await auth.changePassword(user, NEW_PASSWORD, 'Copperfield88Dawn', 'Copperfield88Dawn')).toBeNull()
    const again = await auth.changePassword(user, 'not-my-password-1', 'x', 'x')
    expect(again).toMatchObject({ locked: false })
  })
})

describe('TC-15 (sign-in part) authentication events are audited', () => {
  it('records failures, lockout, password change and sign-in', async () => {
    for (let i = 0; i < 5; i++) await auth.signIn(FIXTURE.email, 'wrong-password-1')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 16 * 60_000)
    const first = await auth.signIn(FIXTURE.email, FIXTURE.temp)
    if (first.status !== 'NEW_PASSWORD_REQUIRED') throw new Error(first.status)
    await auth.completeNewPassword(first.challenge, NEW_PASSWORD, NEW_PASSWORD)

    const actions = auth.authEvents().map((e) => e.action)
    expect(actions).toContain('SIGN_IN_FAILED')
    expect(actions).toContain('ACCOUNT_LOCKED')
    expect(actions).toContain('PASSWORD_CHANGED')
    expect(actions).toContain('SIGNED_IN')
    for (const e of auth.authEvents()) {
      expect(e.at).toBeTruthy()
      expect(e.target).toBeTruthy()
    }
  })
})
