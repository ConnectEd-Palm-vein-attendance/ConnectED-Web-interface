/*
 * Learner administration and sync status. Edits are sent to the sync hub (where phones also
 * write) and the hub's answer is mirrored here at once; the pull loop later re-delivers the
 * same change harmlessly. If the hub can't be reached nothing changes: the admin is told, and
 * retrying is safe because each request carries its own mutation id.
 */
import crypto from 'node:crypto'
import { HubError } from './hub.mjs'
import { applyLearners, syncAll } from './mirror.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EDITORS = ['SYSTEM_ADMIN', 'SCHOOL_ADMIN'] // create, edit, withdraw, record consent
// not counsellors: their remit is the early-warning list, not the whole directory
const READERS = ['SYSTEM_ADMIN', 'SCHOOL_ADMIN', 'HEAD_TEACHER', 'CLASS_TEACHER']

const shape = (r) => ({
  studentId: r.student_id,
  schoolId: r.school_id,
  classId: r.class_id,
  admissionNo: r.admission_no,
  gender: r.gender,
  name: r.name,
  status: r.status,
  version: r.version,
  consent: r.consent,
})

export function registerLearnerRoutes(app, { db, getHub, requireUser, HttpError }) {
  const bad = (m) => new HttpError(400, m)
  const forbidden = (m = "You can't do that.") => new HttpError(403, m)

  const hubOrFail = () => {
    const hub = getHub()
    if (!hub) throw new HttpError(503, 'The sync service is not configured on this server.')
    return hub
  }
  const canEdit = (user) => {
    if (!EDITORS.includes(user.role)) throw forbidden('Only school and system administrators can change learner records.')
  }

  /** Which school this request is about, confined to the user's own unless they are a system admin. */
  async function school(user, wanted) {
    const id = user.role === 'SYSTEM_ADMIN' ? wanted : user.schoolId
    if (!id) throw bad('Say which school (schoolId).')
    if (user.role !== 'SYSTEM_ADMIN' && wanted && wanted !== user.schoolId) throw forbidden("This isn't your school.")
    const r = await db.query('SELECT school_id, hub_school_id FROM schools WHERE school_id = $1', [id])
    if (!r.rows[0]) throw bad('Unknown school.')
    if (!r.rows[0].hub_school_id) throw new HttpError(409, "This school isn't connected to the sync service yet.")
    return r.rows[0]
  }

  async function ownLearner(user, id) {
    const r = await db.query('SELECT * FROM learners WHERE student_id = $1', [id])
    const l = r.rows[0]
    if (!l || (user.role !== 'SYSTEM_ADMIN' && l.school_id !== user.schoolId)) throw new HttpError(404, 'Learner not found.')
    return l
  }

  /** Send one mutation and mirror the answer. */
  async function mutate(sch, mutation, retryId) {
    const hub = hubOrFail()
    if (hub.readOnly) {
      throw new HttpError(409, "Learners can't be added or changed from this dashboard yet while it syncs through the cloud service. Nothing was changed.")
    }
    // a caller that retries sends the same id, so the hub applies the change once
    const mutationId = typeof retryId === 'string' && UUID.test(retryId) ? retryId : crypto.randomUUID()
    let out
    try {
      out = await hub.post(`/internal/v1/schools/${sch.hub_school_id}/directory/mutations`, {
        mutations: [{ client_mutation_id: mutationId, ...mutation }],
      })
    } catch (e) {
      if (e instanceof HubError && e.status >= 400 && e.status < 500) throw bad(e.message)
      throw new HttpError(502, "The sync service didn't answer, so the change may or may not have been saved. Check the learner list before trying again.")
    }
    const r = out.results[0]
    if (r.outcome === 'ACKED') {
      await db.tx((t) => applyLearners(t, sch.school_id, [r.student]))
      return r.student
    }
    if (r.outcome === 'CONFLICT') {
      await db.tx((t) => applyLearners(t, sch.school_id, [r.student]))
      const e = new HttpError(409, 'Someone changed this learner since you opened it. The latest version is shown; redo your edit.')
      e.learner = shape({ ...r.student, school_id: sch.school_id })
      throw e
    }
    if (r.outcome === 'REJECTED') throw bad(r.message)
    throw new HttpError(503, 'The sync service could not store the change. Try again.')
  }

  app.get('/api/learners', requireUser(), async (req, res) => {
    if (!READERS.includes(req.user.role)) throw forbidden()
    const sch = req.user.role === 'SYSTEM_ADMIN' ? String(req.query.schoolId ?? '') : req.user.schoolId
    if (!sch) throw bad('Say which school (schoolId).')
    if (req.user.role !== 'SYSTEM_ADMIN' && req.query.schoolId && req.query.schoolId !== sch) throw forbidden("This isn't your school.")
    // a class teacher sees only their own class; with none assigned, that is nothing (not everything)
    if (req.user.role === 'CLASS_TEACHER' && !req.user.classId) throw forbidden('No class is assigned to your account yet.')
    const classId = req.user.role === 'CLASS_TEACHER' ? req.user.classId : req.query.classId ? String(req.query.classId) : null
    const { rows } = await db.query(
      `SELECT * FROM learners WHERE school_id = $1 AND ($2::text IS NULL OR class_id = $2) AND ($3::boolean OR status = 'ACTIVE') ORDER BY class_id, student_id`,
      [sch, classId, req.query.includeWithdrawn === '1'],
    )
    res.json({ learners: rows.map(shape) })
  })

  app.post('/api/learners', requireUser(), async (req, res) => {
    canEdit(req.user)
    const sch = await school(req.user, req.body?.schoolId ? String(req.body.schoolId) : undefined)
    const b = req.body ?? {}
    const s = await mutate(sch, { op: 'student.create', class_id: b.classId, name: b.name, gender: b.gender ?? null, ...(b.admissionNo ? { admission_no: b.admissionNo } : {}) }, b.clientMutationId)
    res.status(201).json({ learner: shape({ ...s, school_id: sch.school_id }) })
  })

  app.patch('/api/learners/:id', requireUser(), async (req, res) => {
    canEdit(req.user)
    const l = await ownLearner(req.user, req.params.id)
    const sch = await school(req.user, l.school_id)
    const f = req.body?.fields ?? {}
    const fields = {}
    if ('name' in f) fields.name = f.name
    if ('gender' in f) fields.gender = f.gender
    if ('classId' in f) fields.class_id = f.classId
    if ('admissionNo' in f) fields.admission_no = f.admissionNo
    const s = await mutate(sch, { op: 'student.update', student_id: l.student_id, expected_version: req.body?.expectedVersion, fields })
    res.json({ learner: shape({ ...s, school_id: sch.school_id }) })
  })

  app.post('/api/learners/:id/withdraw', requireUser(), async (req, res) => {
    canEdit(req.user)
    const l = await ownLearner(req.user, req.params.id)
    const sch = await school(req.user, l.school_id)
    const s = await mutate(sch, { op: 'student.withdraw', student_id: l.student_id, expected_version: req.body?.expectedVersion })
    res.json({ learner: shape({ ...s, school_id: sch.school_id }) })
  })

  app.post('/api/learners/:id/consent', requireUser(), async (req, res) => {
    canEdit(req.user)
    const l = await ownLearner(req.user, req.params.id)
    const sch = await school(req.user, l.school_id)
    const s = await mutate(sch, { op: 'student.consent', student_id: l.student_id, expected_version: req.body?.expectedVersion, consent: req.body?.consent })
    res.json({ learner: shape({ ...s, school_id: sch.school_id }) })
  })

  // ---------------------------------------------------------------- sync status
  app.get('/api/sync/status', requireUser(), async (req, res) => {
    if (!EDITORS.includes(req.user.role) && req.user.role !== 'HEAD_TEACHER') throw forbidden()
    const { rows } = await db.query(
      `SELECT c.school_id, c.feed, c.last_ok_at, c.last_error
         FROM hub_checkpoints c WHERE ($1::text IS NULL OR c.school_id = $1) ORDER BY c.school_id, c.feed`,
      [req.user.role === 'SYSTEM_ADMIN' ? null : req.user.schoolId],
    )
    res.json({ configured: !!getHub(), feeds: rows })
  })

  app.post('/api/sync/run', requireUser(), async (req, res) => {
    canEdit(req.user)
    const results = await syncAll(db, hubOrFail())
    res.json({ results: req.user.role === 'SYSTEM_ADMIN' ? results : results.filter((r) => r.school_id === req.user.schoolId) })
  })

}
