/*
 * ConnectEd web API: sign-in, sessions and account management, backed by Postgres.
 * Role rules come from src/data/roles.ts, the same table the UI uses, and are enforced
 * here regardless of what the browser shows. Attendance analytics come from server/analytics/.
 */
import crypto from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { CREATABLE_ROLES } from '../src/data/roles.ts'
import { passwordProblem } from '../src/auth/policy.ts'
import { hashPassword, pool, db, sha256, tempPassword, verifyPassword } from './lib.mjs'
import { hubFromEnv } from './hub.mjs'
import { appsyncFromEnv } from './appsync.mjs'
import { startSyncLoop } from './mirror.mjs'
import { registerLearnerRoutes } from './learners.mjs'
import { registerAnalyticsRoutes } from './analytics/routes.mjs'
import { startAnalyticsLoop } from './analytics/engine.mjs'

const PROD = process.env.NODE_ENV === 'production'
const COOKIE = 'ce_session'
const IDLE_MS = 30 * 60_000
const MAX_AGE_MS = 12 * 60 * 60_000
const MAX_FAILS = 5
const LOCK_SECONDS = 60

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const bad = (m) => new HttpError(400, m)
const forbidden = (m = "You can't do that.") => new HttpError(403, m)

const publicUser = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  role: r.role,
  schoolId: r.school_id,
  classId: r.class_id,
  active: r.active,
  mustChangePassword: r.must_change_password,
  createdAt: r.created_at,
  createdBy: r.created_by,
  lastLoginAt: r.last_login_at,
})

const logEvent = (actor, action, target, db = pool) =>
  db.query('INSERT INTO account_events (actor, action, target) VALUES ($1,$2,$3)', [actor, action, target])

function cookieOf(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return null
}
function setSession(res, token) {
  res.append('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_MS / 1000}${PROD ? '; Secure' : ''}`)
}
function clearSession(res) {
  res.append('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${PROD ? '; Secure' : ''}`)
}

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '10kb' }))
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // CSRF: cookies are SameSite=Lax; also require JSON bodies and a same-origin Origin.
    if (req.method === 'POST' && !req.is('application/json')) return next(new HttpError(415, 'Send JSON.'))
    const origin = req.headers.origin
    if (origin) {
      const o = new URL(origin)
      // In development the Vite dev server proxies /api and rewrites Host, so accept localhost origins there.
      const devLocal = !PROD && (o.hostname === 'localhost' || o.hostname === '127.0.0.1')
      if (o.host !== req.headers.host && !devLocal) return next(forbidden('Cross-origin request refused.'))
    }
  }
  next()
})

// ---------------------------------------------------------------- sessions
async function loadUser(req, { touch }) {
  const token = cookieOf(req, COOKIE)
  if (!token) return null
  const { rows } = await pool.query(
    `SELECT u.*, s.id AS session_id FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND s.last_seen_at > now() - ($2 * interval '1 millisecond') AND u.active`,
    [sha256(token), IDLE_MS],
  )
  if (!rows[0]) return null
  if (touch) await pool.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [rows[0].session_id])
  return rows[0]
}
const requireUser = (touch = true) => async (req, res, next) => {
  const row = await loadUser(req, { touch })
  if (!row) {
    clearSession(res)
    throw new HttpError(401, 'Sign in to continue.')
  }
  req.row = row
  req.user = publicUser(row)
  next()
}

// ---------------------------------------------------------------- auth
app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase()
  const password = String(req.body?.password ?? '')
  const generic = new HttpError(401, 'Incorrect email or password.')
  const { rows } = await pool.query('SELECT *, (locked_until > now()) AS locked FROM users WHERE email = $1', [email])
  const u = rows[0]
  if (!u) {
    await verifyPassword(password, DUMMY_HASH).catch(() => false) // similar timing for unknown emails
    throw generic
  }
  if (u.locked) {
    const secs = Math.max(1, Math.ceil((new Date(u.locked_until) - Date.now()) / 1000))
    throw new HttpError(429, `Too many attempts. Try again in ${secs} seconds.`)
  }
  if (!(await verifyPassword(password, u.password_hash))) {
    const r = await pool.query(
      `UPDATE users SET
         failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
         locked_until    = CASE WHEN failed_attempts + 1 >= $2 THEN now() + ($3 * interval '1 second') ELSE locked_until END
       WHERE id = $1 RETURNING locked_until > now() AS locked`,
      [u.id, MAX_FAILS, LOCK_SECONDS],
    )
    await logEvent('system', r.rows[0].locked ? 'LOCKED' : 'SIGN_IN_FAILED', u.email)
    throw generic
  }
  if (!u.active) throw forbidden('This account is disabled. Ask your administrator.')

  const token = crypto.randomBytes(32).toString('base64url')
  await pool.query('DELETE FROM sessions WHERE expires_at < now()')
  await pool.query('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1,$2, now() + ($3 * interval \'1 millisecond\'))', [u.id, sha256(token), MAX_AGE_MS])
  const upd = await pool.query('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1 RETURNING *', [u.id])
  setSession(res, token)
  res.json({ user: publicUser(upd.rows[0]) })
})

app.post('/api/auth/logout', async (req, res) => {
  const token = cookieOf(req, COOKIE)
  if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)])
  clearSession(res)
  res.json({ ok: true })
})

// `passive=1` checks the session without counting as user activity (used by background polling).
app.get('/api/auth/me', async (req, res, next) => {
  try {
    await requireUser(req.query.passive !== '1')(req, res, () => res.json({ user: req.user }))
  } catch (e) {
    next(e)
  }
})

app.post('/api/auth/change-password', requireUser(), async (req, res) => {
  const { current, next } = req.body ?? {}
  if (typeof current !== 'string' || typeof next !== 'string') throw bad('Enter the current and new password.')
  if (!(await verifyPassword(current, req.row.password_hash))) throw bad('Current password is incorrect.')
  const problem = passwordProblem(next, req.row.email)
  if (problem) throw bad(problem)
  if (next === current) throw bad('Choose a password different from the current one.')
  const hash = await hashPassword(next)
  await pool.query('UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1', [req.row.id, hash])
  await pool.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.row.id, req.row.session_id])
  await logEvent(req.row.email, 'PASSWORD_CHANGED', req.row.email)
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.row.id])
  res.json({ user: publicUser(rows[0]) })
})

// ---------------------------------------------------------------- accounts
const MANAGERS = ['SYSTEM_ADMIN', 'SCHOOL_ADMIN']
const needManager = (req, _res, next) => (MANAGERS.includes(req.user.role) ? next() : next(forbidden('Account management is for school and system administrators.')))
const canManage = (actor, target) =>
  target.id !== actor.id &&
  CREATABLE_ROLES[actor.role].includes(target.role) &&
  (actor.role === 'SYSTEM_ADMIN' || target.school_id === actor.schoolId)

async function managed(req) {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.params.id])
  if (!rows[0] || !canManage(req.user, rows[0])) throw forbidden("You can't manage this account.")
  return rows[0]
}

app.get('/api/accounts', requireUser(), needManager, async (req, res) => {
  const { rows } =
    req.user.role === 'SYSTEM_ADMIN'
      ? await pool.query('SELECT * FROM users ORDER BY created_at')
      : await pool.query('SELECT * FROM users WHERE school_id = $1 ORDER BY created_at', [req.user.schoolId])
  res.json({ accounts: rows.map(publicUser) })
})

app.get('/api/accounts/events', requireUser(), needManager, async (_req, res) => {
  const { rows } = await pool.query('SELECT at, actor, action, target FROM account_events ORDER BY at DESC, id DESC LIMIT 8')
  res.json({ events: rows })
})

// the classes a teacher can be assigned to, for schools that have synced theirs
app.get('/api/accounts/classes', requireUser(), needManager, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT class_id AS "classId", school_id AS "schoolId", name FROM hub_classes WHERE ($1::text IS NULL OR school_id = $1) ORDER BY school_id, form NULLS LAST, name`,
    [req.user.role === 'SYSTEM_ADMIN' ? null : req.user.schoolId],
  )
  res.json({ classes: rows })
})

app.post('/api/accounts', requireUser(), needManager, async (req, res) => {
  const actor = req.user
  const name = String(req.body?.name ?? '').trim()
  const email = String(req.body?.email ?? '').trim().toLowerCase()
  const role = String(req.body?.role ?? '')
  const classId = req.body?.classId ? String(req.body.classId) : null
  if (!CREATABLE_ROLES[actor.role].includes(role)) throw forbidden(`You can't create ${role.toLowerCase().replace('_', ' ')} accounts.`)
  if (name.length < 2) throw bad('Enter the full name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email address.')
  if (role === 'CLASS_TEACHER' && !classId) throw bad('Choose the class this teacher is assigned to.')

  let schoolId = null
  if (role !== 'SYSTEM_ADMIN') {
    schoolId = actor.role === 'SYSTEM_ADMIN' ? String(req.body?.schoolId ?? 'SCH-0001') : actor.schoolId
    const s = await pool.query('SELECT 1 FROM schools WHERE school_id = $1', [schoolId])
    if (!s.rowCount) throw bad('Unknown school.')
  }
  if (role === 'CLASS_TEACHER') {
    const own = await pool.query('SELECT class_id FROM hub_classes WHERE school_id = $1', [schoolId])
    // a school that hasn't synced yet has no class list: its demo classes are accepted
    if (own.rows.length && !own.rows.some((c) => c.class_id === classId)) throw bad("That class isn't in this school.")
  }
  const password = tempPassword()
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, role, school_id, class_id, password_hash, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [name, email, role, schoolId, role === 'CLASS_TEACHER' ? classId : null, await hashPassword(password), actor.email],
    )
    await logEvent(actor.email, 'CREATED', `${email} (${role})`)
    res.status(201).json({ account: publicUser(rows[0]), password })
  } catch (e) {
    if (e.code === '23505') throw bad('An account with this email already exists.')
    throw e
  }
})

app.post('/api/accounts/:id/active', requireUser(), needManager, async (req, res) => {
  const target = await managed(req)
  const active = req.body?.active === true
  const r = await pool.query(
    `UPDATE users SET active = $2 WHERE id = $1
       AND NOT ($2 = false AND role = 'SYSTEM_ADMIN' AND (SELECT count(*) FROM users WHERE role = 'SYSTEM_ADMIN' AND active) <= 1)`,
    [target.id, active],
  )
  if (!r.rowCount) throw bad('At least one active system administrator is required.')
  if (!active) await pool.query('DELETE FROM sessions WHERE user_id = $1', [target.id])
  await logEvent(req.user.email, active ? 'ENABLED' : 'DISABLED', target.email)
  res.json({ ok: true })
})

app.post('/api/accounts/:id/reset-password', requireUser(), needManager, async (req, res) => {
  const target = await managed(req)
  const password = tempPassword()
  await pool.query('UPDATE users SET password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = NULL WHERE id = $1', [target.id, await hashPassword(password)])
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [target.id])
  await logEvent(req.user.email, 'PASSWORD_RESET', target.email)
  res.json({ password })
})

// ---------------------------------------------------------------- learners + sync with the hub
// AppSync, when its variables are set, replaces the sync hub
const hub = appsyncFromEnv() ?? hubFromEnv()
registerLearnerRoutes(app, { db, getHub: () => hub, requireUser, HttpError })

// ---------------------------------------------------------------- analytics: insights, drill-down, calendar
registerAnalyticsRoutes(app, { db, requireUser, HttpError })

// ---------------------------------------------------------------- static (production) + errors
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
if (PROD && existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')))
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.learner ? { learner: err.learner } : {}) })
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Send valid JSON.' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong on the server.' })
})

const DUMMY_HASH = await hashPassword('timing-equaliser')
const port = Number(process.env.PORT ?? 8787)
app.listen(port, () => {
  console.log(`ConnectEd API on http://localhost:${port}`)
  if (hub) {
    startSyncLoop(db, hub, { intervalMs: Number(process.env.HUB_SYNC_SECONDS ?? 60) * 1000 })
    console.log(`Pulling from ${hub.name ?? 'the sync hub'} every`, process.env.HUB_SYNC_SECONDS ?? 60, 'seconds.')
  } else console.warn('Neither APPSYNC_URL / APPSYNC_API_KEY nor HUB_URL / HUB_SERVICE_KEY is set: learner sync is off.')
  // runs schools whose attendance changed, and refreshes every school at least every 30 minutes
  startAnalyticsLoop(db)
})
