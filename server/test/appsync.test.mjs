import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { inspect } from 'node:util'
import { testDb } from './pglite.mjs'
import { appsyncFromEnv, createAppSync } from '../appsync.mjs'
import { applyAttendance, syncAll } from '../mirror.mjs'
import { registerLearnerRoutes } from '../learners.mjs'

const URL_ = 'https://abc.appsync-api.eu-north-1.amazonaws.com/graphql'
const KEY = 'test-key-not-real'
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers })

/** An AppSync that serves what is in `state`, two rows a page. */
function service(state) {
  const calls = []
  const page = (rows, from) => {
    const start = from ? Number(from) : 0
    return { items: rows.slice(start, start + 2), nextToken: start + 2 < rows.length ? String(start + 2) : null }
  }
  const fetchImpl = async (url, init) => {
    const { query, variables } = JSON.parse(init.body)
    calls.push({ url, init, query, variables })
    if (query.includes('listClasses')) return json({ data: { listClasses: page(state.classes, variables.nextToken) } })
    if (query.includes('listStudents')) return json({ data: { listStudents: page(state.students, variables.nextToken) } })
    const rows = state.attendance.filter((a) => !a.hidden && (!variables.after || a.changeKey > variables.after)).sort((a, b) => (a.changeKey < b.changeKey ? -1 : 1))
    return json({ data: { listAttendanceChanges: { items: rows.slice(0, 2), nextToken: rows.length > 2 ? 'more' : null } } })
  }
  return { calls, fetchImpl }
}
const student = (n, over = {}) => ({ studentId: `SCH01-000${n}`, classId: 'SCH01-F1', name: `Learner ${n}`, ...over })
const T0 = Date.parse('2026-11-26T08:00:00.000Z')
const mark = (n, offset, over = {}) => ({
  studentId: `SCH01-000${n}`, classId: 'SCH01-F1', date: '2026-11-26', status: 'PRESENT', captureMethod: 'QR',
  capturedAt: '2026-11-26T07:00:00Z', syncedAt: new Date(T0 + offset).toISOString(), changeKey: `${T0 + offset}#2026-11-26#SCH01-000${n}`,
  clientMutationId: `m${n}-${offset}`, captureDeviceId: 'phone-1', syncAttemptCount: 0, ...over,
})
async function web() {
  const db = await testDb()
  await db.query("UPDATE schools SET hub_school_id = 'SCH01' WHERE school_id = 'SCH-0001'")
  return db
}
const client = (s, over = {}) => createAppSync({ url: URL_, apiKey: KEY, fetchImpl: s.fetchImpl, sleep: async () => {}, ...over })

test('mirror pulls learners, classes and attendance from AppSync across pages', async () => {
  const db = await web()
  const state = {
    classes: [1, 2, 3].map((n) => ({ classId: `SCH01-F${n}`, name: `Form ${n}`, form: n, stream: null })),
    students: [student(1, { version: 3, gender: 'F', consent: 'GRANTED', admissionNo: 'A1' }), student(2), student(3, { status: 'WITHDRAWN', version: 2 }), { studentId: 'LOC-abc-1', classId: '7', name: 'Old upload' }],
    attendance: [mark(1, 0), mark(2, 1000), mark(3, 2000), mark(4, 3000, { status: 'MAYBE' }), mark(5, 4000, { captureDeviceId: null, reasonCode: 'ILLNESS', status: 'ABSENT' })],
  }
  const s = service(state)
  const source = client(s, { log: { warn() {} } })
  try {
    let [r] = await syncAll(db, source)
    assert.deepEqual([r.errors, r.directory, r.attendance, r.batches], [[], 3, 4, 0])
    const learners = (await db.query('SELECT student_id, admission_no, status, consent, version, gender FROM learners ORDER BY student_id')).rows
    assert.deepEqual(learners.map((l) => Object.values(l)), [
      ['SCH01-0001', 'A1', 'ACTIVE', 'GRANTED', 3, 'F'],
      ['SCH01-0002', '0002', 'ACTIVE', 'UNKNOWN', 0, null],
      ['SCH01-0003', '0003', 'WITHDRAWN', 'UNKNOWN', 2, null],
    ])
    assert.equal((await db.query('SELECT 1 FROM hub_classes')).rows.length, 3)
    const last = (await db.query("SELECT capture_device_id, reason_code, school_id FROM attendance_records WHERE student_id = 'SCH01-0005'")).rows[0]
    assert.deepEqual(Object.values(last), ['unknown', 'ILLNESS', 'SCH-0001'])
    // the key only ever travels as a header to the configured address
    for (const c of s.calls) {
      assert.equal(c.url, URL_)
      assert.equal(c.init.headers['x-api-key'], KEY)
      assert.equal(c.init.redirect, 'error')
      assert.ok(!c.init.body.includes(KEY))
    }
    state.students[1] = student(2, { name: 'Renamed', version: 1 })
    ;[r] = await syncAll(db, source)
    assert.deepEqual([r.errors, r.directory, r.attendance], [[], 1, 0])
  } finally {
    await db.close()
  }
})

test('attendance cursor re-reads an overlap window, so a late index write is not skipped', async () => {
  const db = await web()
  const late = mark(2, 10_000, { hidden: true })
  const state = { classes: [], students: [], attendance: [mark(1, 0), late, mark(3, 20_000)] }
  const s = service(state)
  const source = client(s, { overlapMs: 60_000 })
  const count = async () => (await db.query('SELECT 1 FROM attendance_records')).rows.length
  try {
    await syncAll(db, source)
    assert.equal(await count(), 2)
    delete late.hidden
    const before = s.calls.length
    const [r] = await syncAll(db, source)
    assert.equal(r.attendance, 1)
    assert.equal(await count(), 3)
    const feed = s.calls.slice(before).filter((c) => c.query.includes('listAttendanceChanges'))
    assert.equal(feed[0].variables.after, String(T0 + 20_000 - 60_000))
    // the second page of the same pull carries on from the last row instead
    assert.equal(feed[1].variables.after, late.changeKey)
    // later pulls start from the window again, not from the page boundary
    const again = s.calls.length
    await syncAll(db, source)
    assert.equal(s.calls.slice(again).find((c) => c.query.includes('listAttendanceChanges')).variables.after, String(T0 + 20_000 - 60_000))
  } finally {
    await db.close()
  }
})

test('retries throttling and server errors; stops at once on a refused key', async () => {
  const waits = []
  const replies = [
    () => json({}, 429, { 'retry-after': '7' }),
    () => json({}, 503),
    () => json({ data: null, errors: [{ errorType: 'DynamoDB:ProvisionedThroughputExceededException', message: 'slow' }] }),
    () => json({ data: { listAttendanceChanges: { items: [], nextToken: null } } }),
  ]
  let n = 0
  const hub = createAppSync({ url: URL_, apiKey: KEY, fetchImpl: async () => replies[n++](), sleep: async (ms) => waits.push(ms) })
  const out = await hub.get('/internal/v1/schools/SCH01/attendance/changes?limit=5')
  assert.deepEqual([out.records, out.has_more, out.next_cursor, waits[0], n], [[], false, null, 7000, 4])
  for (const [reply, status, message] of [
    [json({ errors: [{ errorType: 'UnauthorizedException', message: 'You are not authorized' }] }, 401), 401, /refused the API key/],
    [json({ data: null, errors: [{ errorType: 'Unauthorized', message: 'no' }] }), 401, /refused the API key/],
    [json({ data: { listAttendanceChanges: null }, errors: [{ message: 'Validation error of type FieldUndefined' }] }), 200, /FieldUndefined/],
  ]) {
    let tries = 0
    const h = createAppSync({ url: URL_, apiKey: KEY, fetchImpl: async () => (tries++, reply), sleep: async () => {} })
    const e = await h.get('/internal/v1/schools/SCH01/attendance/changes').then(() => null, (x) => x)
    assert.equal(e.status, status)
    assert.match(e.message, message)
    assert.ok(!e.message.includes(KEY))
    assert.equal(tries, 1)
  }
  let tries = 0
  const down = createAppSync({ url: URL_, apiKey: KEY, fetchImpl: async () => { tries++; throw new TypeError(`x-api-key: ${KEY}`) }, sleep: async () => {} })
  await assert.rejects(down.get('/internal/v1/schools/SCH01/catalog'), (e) => /Can't reach AppSync/.test(e.message) && !e.message.includes(KEY))
  assert.equal(tries, 4)
})

test('settings: both variables or neither, HTTPS only', () => {
  assert.equal(appsyncFromEnv({}), null)
  assert.equal(appsyncFromEnv({ HUB_URL: 'https://hub', HUB_SERVICE_KEY: 'k' }), null)
  assert.equal(appsyncFromEnv({ APPSYNC_URL: URL_, APPSYNC_API_KEY: KEY }).name, 'AppSync')
  assert.throws(() => appsyncFromEnv({ APPSYNC_URL: URL_ }), /both required/)
  assert.throws(() => appsyncFromEnv({ APPSYNC_API_KEY: KEY }), /both required/)
  assert.throws(() => createAppSync({ url: 'http://example.com/graphql', apiKey: KEY }), /https/)
})

test('a bad APPSYNC_URL fails with a fixed message that never repeats the value', () => {
  const messages = new Set()
  // among them the key pasted into the wrong variable
  for (const url of ['da2-secretsecretsecret', 'not a url secret', 'http://secret.example/graphql', 'ftp://secret', 'https://user:secret@host/graphql', 'https://[secret']) {
    const e = caught(() => appsyncFromEnv({ APPSYNC_URL: url, APPSYNC_API_KEY: KEY }))
    assert.ok(e, `accepted: ${url}`)
    // everything Node would print for it, causes and properties included
    assert.ok(!inspect(e, { depth: 5 }).includes('secret'), url)
    messages.add(e.message)
  }
  assert.equal(messages.size, 1)
})
const caught = (fn) => {
  try {
    fn()
  } catch (e) {
    return e
  }
}

test('AppSync: the newer capture wins in the mirror; the hub rule is unchanged', async () => {
  const db = await web()
  const row = async () => (await db.query('SELECT status, client_mutation_id FROM attendance_records')).rows[0]
  const state = { classes: [], students: [], attendance: [mark(1, 10_000, { capturedAt: '2026-11-26T07:00:00Z', clientMutationId: 'first' })] }
  const source = client(service(state))
  try {
    await syncAll(db, source)
    // captured later but stamped earlier by the server (clock difference): still wins
    state.attendance = [mark(1, 5_000, { capturedAt: '2026-11-26T07:05:00Z', status: 'ABSENT', clientMutationId: 'later-capture' })]
    await syncAll(db, source)
    assert.deepEqual(await row(), { status: 'ABSENT', client_mutation_id: 'later-capture' })
    // captured earlier but stamped later: never overwrites
    state.attendance = [mark(1, 60_000, { capturedAt: '2026-11-26T06:00:00Z', clientMutationId: 'older-capture' })]
    const [r] = await syncAll(db, source)
    assert.equal(r.attendance, 0)
    assert.equal((await row()).client_mutation_id, 'later-capture')
    // the hub: newer synced_at wins, whatever was captured when
    const hubRow = (id, synced, captured) => ({
      date: '2026-11-26', student_id: 'SCH01-0001', class_id: 'SCH01-F1', status: 'PRESENT', capture_method: 'QR',
      captured_at: captured, synced_at: synced, client_mutation_id: id, capture_device_id: 'd',
    })
    await db.tx((t) => applyAttendance(t, 'SCH-0001', [hubRow('hub-older-capture', '2026-11-26T09:00:00Z', '2026-11-26T05:00:00Z')]))
    assert.equal((await row()).client_mutation_id, 'hub-older-capture')
    await db.tx((t) => applyAttendance(t, 'SCH-0001', [hubRow('hub-older-sync', '2026-11-26T08:00:00Z', '2026-11-26T10:00:00Z')]))
    assert.equal((await row()).client_mutation_id, 'hub-older-capture')
  } finally {
    await db.close()
  }
})

/** A sync hub holding one learner and one mark. */
const hubSource = {
  async get(path) {
    const learner = { student_id: 'SCH01-0001', class_id: 'SCH01-F1', admission_no: '1', gender: null, name: 'Hub Name', status: 'ACTIVE', consent: 'GRANTED', version: 9 }
    if (path.includes('/catalog')) return { classes: [], students: [learner], directory_seq: '4' }
    if (path.includes('/directory/')) return { changes: [], has_more: false, next_after: '4' }
    if (path.includes('/attendance/')) {
      const record = { date: '2026-11-25', student_id: 'SCH01-0001', class_id: 'SCH01-F1', status: 'PRESENT', captured_at: '2026-11-25T07:00:00Z', synced_at: '2026-11-25T07:00:01Z', client_mutation_id: 'h', capture_device_id: 'd' }
      return { records: [record], has_more: false, next_cursor: Buffer.from('{"t":"2026-11-25T07:00:01Z","d":"2026-11-25","s":"SCH01-0001"}').toString('base64url') }
    }
    return { events: [], has_more: false, next_after: '0' }
  },
}
const FOLLOW_UPS = ['insight_status', 'insight_events', 'school_rules', 'rule_changes', 'school_calendar']

test('switching source is refused until the mirror is cleared with the README SQL, which keeps follow-ups', async () => {
  const db = await web()
  const state = { classes: [], students: [student(1, { name: 'Cloud Name', version: 1 })], attendance: [mark(1, 0)] }
  const s = service(state)
  const cloud = client(s)
  const snapshot = async () => JSON.stringify([
    (await db.query('SELECT name, version FROM learners')).rows,
    (await db.query('SELECT client_mutation_id FROM attendance_records ORDER BY 1')).rows,
    (await db.query('SELECT feed, cursor FROM hub_checkpoints ORDER BY feed')).rows,
  ])
  try {
    let [r] = await syncAll(db, hubSource)
    assert.deepEqual(r.errors, [])
    ;[r] = await syncAll(db, hubSource)
    assert.deepEqual(r.errors, [], 'hub after hub is untouched')
    const before = await snapshot()
    ;[r] = await syncAll(db, cloud)
    assert.match(r.errors.join(), /mirrored from the sync hub/)
    assert.equal(s.calls.length, 0)
    assert.equal(await snapshot(), before)
    assert.match((await db.query("SELECT last_error FROM hub_checkpoints WHERE feed = 'directory'")).rows[0].last_error, /Clear its mirrored rows/)

    await db.query("INSERT INTO school_rules VALUES ('SCH-0001', 20, 5, 3, 80, 'me', now())")
    await db.query("INSERT INTO rule_changes (school_id, actor, after) VALUES ('SCH-0001', 'me', '{}')")
    await db.query("INSERT INTO school_calendar (school_id, kind, name, starts_on, ends_on) VALUES ('SCH-0001','TERM','t','2026-09-01','2026-12-01')").catch(async () => {
      throw new Error(`calendar columns: ${(await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'school_calendar'")).rows.map((x) => x.column_name)}`)
    })
    await db.query("INSERT INTO insight_status (key, school_id, status, severity_at, actor) VALUES ('k', 'SCH-0001', 'DISMISSED', 'HIGH', 'me')")
    await db.query("INSERT INTO insight_events (key, school_id, status, actor) VALUES ('k', 'SCH-0001', 'DISMISSED', 'me')")
    const count = async (t) => (await db.query(`SELECT 1 FROM ${t}`)).rows.length

    const blocks = [...(await readFile(new URL('../../README.md', import.meta.url), 'utf8')).replace(/\r/g, '').matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1])
    assert.equal(blocks.length, 2)
    await db.pg.exec(blocks[0])
    for (const t of FOLLOW_UPS) assert.equal(await count(t), 1, t)
    for (const t of ['learners', 'attendance_records', 'hub_checkpoints']) assert.equal(await count(t), 0, t)
    ;[r] = await syncAll(db, cloud)
    assert.deepEqual(r.errors, [])
    assert.equal((await db.query('SELECT name FROM learners')).rows[0].name, 'Cloud Name')
    await db.query('DELETE FROM insight_status') // as the analytics would while refilling
    await db.pg.exec(blocks[1])
    assert.equal(await count('insight_status'), 1)

    // and the other way round
    const cloudRows = await snapshot()
    ;[r] = await syncAll(db, hubSource)
    assert.match(r.errors.join(), /mirrored from AppSync/)
    assert.equal(await snapshot(), cloudRows)
  } finally {
    await db.close()
  }
})

test('learner changes from the web are refused in AppSync mode and change nothing', async () => {
  const db = await web()
  await db.query("INSERT INTO learners (student_id, school_id, class_id, admission_no, name, status, consent, version) VALUES ('SCH01-0001','SCH-0001','SCH01-F1','1','Kept','ACTIVE','UNKNOWN',1)")
  const routes = {}
  const app = Object.fromEntries(['get', 'post', 'patch'].map((m) => [m, (path, ...h) => (routes[`${m} ${path}`] = h.at(-1))]))
  class HttpError extends Error {
    constructor(status, message) {
      super(message)
      this.status = status
    }
  }
  const s = service({ classes: [], students: [], attendance: [] })
  const source = client(s)
  registerLearnerRoutes(app, { db, getHub: () => source, requireUser: () => (_q, _s, next) => next(), HttpError })
  const user = { role: 'SCHOOL_ADMIN', schoolId: 'SCH-0001' }
  const params = { id: 'SCH01-0001' }
  try {
    for (const [route, body] of [
      ['post /api/learners', { classId: 'SCH01-F1', name: 'New' }],
      ['patch /api/learners/:id', { fields: { name: 'Changed' }, expectedVersion: 1 }],
      ['post /api/learners/:id/withdraw', { expectedVersion: 1 }],
      ['post /api/learners/:id/consent', { expectedVersion: 1, consent: 'GRANTED' }],
    ]) {
      await assert.rejects(routes[route]({ user, params, body, query: {} }, {}), (e) => e.status === 409 && /Nothing was changed/.test(e.message), route)
    }
    assert.equal(s.calls.length, 0)
    assert.deepEqual((await db.query('SELECT name, status, consent, version FROM learners')).rows, [{ name: 'Kept', status: 'ACTIVE', consent: 'UNKNOWN', version: 1 }])
  } finally {
    await db.close()
  }
})
