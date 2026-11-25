import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { testDb } from './pglite.mjs'
import { makeSchool, TERM, TODAY } from './fixtures.mjs'
import { applyAttendance, applyLearners, syncSchool } from '../mirror.mjs'
import { runAll, runSchool, schoolsDue } from '../analytics/engine.mjs'
import { registerAnalyticsRoutes } from '../analytics/routes.mjs'

let db
let server
let base

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const USERS = {
  admin: { role: 'SYSTEM_ADMIN', schoolId: null, classId: null },
  head: { role: 'HEAD_TEACHER', schoolId: 'SCH-T1', classId: null },
  teacher: { role: 'CLASS_TEACHER', schoolId: 'SCH-T1', classId: 'T-F3' },
  other: { role: 'HEAD_TEACHER', schoolId: 'SCH-OTHER', classId: null },
}

before(async () => {
  db = await testDb()
  // a school mirrored from the hub, with the planted patterns
  const f = makeSchool({ plants: ['dropout', 'classCrash', 'missing', 'chronic'] })
  await db.query(`INSERT INTO schools (school_id, name, county, hub_school_id) VALUES ('SCH-T1','Test Secondary','Machakos','T1'), ('SCH-OTHER','Other School','Kitui','T2')`)
  for (const c of f.classes) await db.query('INSERT INTO hub_classes (class_id, school_id, name, form) VALUES ($1,$2,$3,$4)', [c.id, 'SCH-T1', c.name, c.form])
  await db.tx((t) =>
    applyLearners(
      t,
      'SCH-T1',
      f.learners.map((l) => ({ student_id: l.id, class_id: l.classId, admission_no: l.id, gender: l.gender, name: l.name, status: 'ACTIVE', consent: 'GRANTED', version: 1 })),
    ),
  )
  const cls = new Map(f.learners.map((l) => [l.id, l.classId]))
  const rows = []
  for (const [id, hist] of f.marks)
    for (const m of hist)
      rows.push({
        date: m.date,
        student_id: id,
        class_id: cls.get(id),
        status: m.status,
        reason_code: m.status === 'ABSENT' ? 'ILLNESS' : null,
        capture_method: 'QR',
        captured_at: `${m.date}T05:00:00Z`,
        synced_at: `${m.date}T06:00:00Z`,
        client_mutation_id: `${id}-${m.date}`,
        capture_device_id: `DEV-${cls.get(id)}`,
      })
  for (let i = 0; i < rows.length; i += 2000) await db.tx((t) => applyAttendance(t, 'SCH-T1', rows.slice(i, i + 2000)))
  await db.query(`INSERT INTO school_calendar (school_id, kind, name, starts_on, ends_on) VALUES (NULL, 'TERM', $1, $2, $3)`, [TERM.name, TERM.start, TERM.end])

  const app = express()
  app.use(express.json())
  const requireUser = () => (req, _res, next) => {
    req.user = USERS[req.headers['x-test-user']]
    if (!req.user) throw new HttpError(401, 'Sign in to continue.')
    next()
  }
  registerAnalyticsRoutes(app, { db, requireUser, HttpError, today: () => TODAY })
  app.use((err, _req, res, _next) => res.status(err.status ?? 500).json({ error: err.message }))
  await new Promise((r) => (server = app.listen(0, r)))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  server?.close()
  await db?.close()
})

const get = async (who, path) => {
  const r = await fetch(base + path, { headers: { 'x-test-user': who } })
  return { status: r.status, body: await r.json() }
}

test('mirroring attendance marks its days for re-summarising', async () => {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM att_dirty WHERE school_id = 'SCH-T1'`)
  assert.ok(rows[0].n >= 50)
  // never analysed, so all are due (SCH-0001 is the schema's default school)
  assert.deepEqual(await schoolsDue(db, 60_000), ['SCH-0001', 'SCH-OTHER', 'SCH-T1'])
})

test('a run summarises, analyses and stores, and the summary matches the raw marks', async () => {
  const out = await runSchool(db, 'SCH-T1', { today: TODAY })
  assert.equal(out.learners, 180)
  assert.ok(out.insights >= 4)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM att_dirty')).rows[0].n, 0)

  const raw = (await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE status <> 'ABSENT')::int AS a FROM attendance_records`)).rows[0]
  const agg = (await db.query(`SELECT sum(marked)::int AS n, sum(present + late)::int AS a FROM att_daily`)).rows[0]
  assert.deepEqual(agg, raw)

  const types = (await db.query(`SELECT type FROM insights WHERE school_id = 'SCH-T1'`)).rows.map((r) => r.type)
  for (const t of ['silent_dropout', 'week_change', 'missing_registers', 'chronic']) assert.ok(types.includes(t), `missing ${t}`)
  const ls = (await db.query(`SELECT severity, absent_streak FROM learner_state WHERE student_id = 'T-F1-00'`)).rows[0]
  assert.equal(ls.severity, 'HIGH')
  assert.ok(ls.absent_streak >= 12)
})

test('re-running keeps first_seen_at and drops findings that no longer hold', async () => {
  const before = (await db.query(`SELECT key, first_seen_at FROM insights WHERE type = 'silent_dropout'`)).rows[0]
  await db.query(`INSERT INTO insights (key, school_id, type, severity, score, title, body, evidence, as_of) VALUES ('stale:SCH-T1:x','SCH-T1','trend','LOW',1,'old','old','{}','2026-01-01')`)
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const after = (await db.query(`SELECT first_seen_at FROM insights WHERE key = $1`, [before.key])).rows[0]
  assert.equal(String(after.first_seen_at), String(before.first_seen_at))
  assert.equal((await db.query(`SELECT 1 FROM insights WHERE key = 'stale:SCH-T1:x'`)).rows.length, 0)
})

test('a correction re-summarises only the day it touched', async () => {
  const day = (await db.query(`SELECT date::text AS d FROM attendance_records ORDER BY date DESC LIMIT 1`)).rows[0].d
  await db.tx((t) =>
    applyAttendance(t, 'SCH-T1', [
      { date: day, student_id: 'T-F1-00', class_id: 'T-F1', status: 'PRESENT', capture_method: 'QR', captured_at: `${day}T07:00:00Z`, synced_at: `${day}T23:00:00Z`, client_mutation_id: 'fix', capture_device_id: 'DEV-T-F1' },
    ]),
  )
  assert.deepEqual((await db.query('SELECT date::text AS d FROM att_dirty')).rows, [{ d: day }])
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const ls = (await db.query(`SELECT absent_streak FROM learner_state WHERE student_id = 'T-F1-00'`)).rows[0]
  assert.equal(ls.absent_streak, 0, 'came back: the streak is over')
})

test('runAll covers every school and the network without failing on an empty one', async () => {
  const out = await runAll(db, { today: TODAY })
  assert.equal(out.schools.length, 3)
  assert.ok(out.schools.every((s) => !s.error))
  assert.equal(out.schools.find((s) => s.schoolId === 'SCH-OTHER').insights, 0)
  // analysed just now and nothing dirty: nobody is due
  assert.deepEqual(await schoolsDue(db, 60_000), [])
  assert.ok(!out.network.error)
})

test('API: a head teacher sees their school, ranked; another school sees none of it', async () => {
  const head = await get('head', '/api/insights?limit=50')
  assert.equal(head.status, 200)
  assert.ok(head.body.insights.length >= 3)
  assert.ok(head.body.insights.every((i) => i.schoolId === 'SCH-T1'))
  assert.equal(head.body.calendarConfigured, true)
  const scores = head.body.insights.map((i) => i.score)
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a))

  assert.equal((await get('other', '/api/insights')).body.insights.length, 0)
  assert.equal((await get('other', '/api/insights?schoolId=SCH-T1')).status, 403)
})

test('API: a class teacher sees only what involves their class', async () => {
  const r = await get('teacher', '/api/insights?limit=50')
  assert.ok(r.body.insights.length >= 1)
  assert.ok(r.body.insights.every((i) => i.classIds.includes('T-F3')))
  assert.equal((await get('teacher', '/api/insights?classId=T-F1')).status, 403)
  assert.equal((await get('teacher', '/api/analytics/series?level=school')).status, 403)
  const own = await get('teacher', '/api/analytics/series?level=class&classId=T-F3&grain=week&from=2026-08-31&to=2026-11-12')
  assert.equal(own.status, 200)
  assert.ok(own.body.points.length >= 10)
})

test('API: series splits and learner lists', async () => {
  const s = await get('head', '/api/analytics/series?level=school&grain=week&split=gender&from=2026-08-31&to=2026-11-12')
  assert.equal(s.status, 200)
  assert.deepEqual([...new Set(s.body.points.map((p) => p.segment))].sort(), ['F', 'M'])
  assert.ok(s.body.points.every((p) => p.rate > 0 && p.rate <= 100))

  const l = await get('head', '/api/analytics/learners?severity=HIGH')
  assert.equal(l.status, 200)
  assert.ok(l.body.learners.length >= 1)
  assert.ok(l.body.learners.every((x) => x.severity === 'HIGH'))

  assert.equal((await get('head', '/api/analytics/series?level=network')).status, 403)
  assert.equal((await get('admin', '/api/analytics/series?level=network&split=school&from=2026-08-31&to=2026-11-12')).status, 200)
  assert.equal((await get('head', '/api/analytics/series?from=yesterday')).status, 400)
})

test('API: page views for the head teacher, scoped for the class teacher and counsellor', async () => {
  USERS.counsellor = { role: 'COUNSELLOR', schoolId: 'SCH-T1', classId: null }
  const av = await get('head', '/api/analytics/availability')
  assert.deepEqual(av.body, { live: true, asOf: TODAY })
  assert.equal((await get('other', '/api/analytics/availability')).body.live, false)
  assert.equal((await get('other', '/api/analytics/overview')).status, 404)

  const o = await get('head', '/api/analytics/overview')
  assert.equal(o.status, 200)
  assert.equal(o.body.byClass.length, 6)
  assert.equal(o.body.period.term.name, TERM.name)
  const t = await get('teacher', '/api/analytics/overview')
  assert.deepEqual(t.body.byClass.map((c) => c.classId), ['T-F3'])
  assert.equal((await get('counsellor', '/api/analytics/overview')).status, 403)

  // (an earlier test brought T-F1-00 back, so their current streak is over)
  const flags = await get('head', '/api/analytics/flags')
  assert.equal(flags.status, 200)
  assert.ok(flags.body.flags.some((x) => x.studentId === 'T-F1-00' && x.streak === 0))
  const streaks = flags.body.flags.filter((x) => x.severity === 'HIGH').map((x) => x.streak)
  assert.ok(streaks.every((n, i) => i === 0 || streaks[i - 1] >= n), 'longest current absence first')
  assert.ok((await get('teacher', '/api/analytics/flags')).body.flags.every((x) => x.classId === 'T-F3'))

  const reg = await get('head', '/api/analytics/classes/T-F5?weeks=2')
  assert.equal(reg.status, 200)
  assert.equal(reg.body.missingDays.length, 3)
  assert.equal((await get('teacher', '/api/analytics/classes/T-F5')).status, 403)
  assert.equal((await get('head', '/api/analytics/classes/NOPE')).status, 404)

  const l = await get('head', '/api/analytics/learner/T-F1-00')
  assert.equal(l.status, 200)
  assert.ok(l.body.state.severity)
  assert.equal(l.body.history.find((h) => h.status === 'ABSENT').reason, 'ILLNESS')
  assert.equal(l.body.methods.QR > 0, true)
  const c = await get('counsellor', '/api/analytics/learner/T-F1-00')
  assert.equal(c.body.methods, null)
  assert.equal((await get('teacher', '/api/analytics/learner/T-F1-00')).status, 403)
})

const send = async (who, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'x-test-user': who, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

test('API: report and capture views', async () => {
  const r = await get('head', '/api/analytics/report')
  assert.equal(r.status, 200)
  assert.equal(r.body.classRows.length, 6)
  assert.equal(r.body.learnerRows.length, 180)
  const days = r.body.classRows.reduce((a, c) => a + c.learnerDays, 0)
  assert.equal(days, (await db.query(`SELECT count(*)::int AS n FROM attendance_records WHERE school_id = 'SCH-T1' AND date <= $1`, [TODAY])).rows[0].n)
  assert.ok((await get('teacher', '/api/analytics/report')).body.classRows.every((c) => c.classId === 'T-F3'))

  const c = await get('head', '/api/analytics/capture')
  assert.equal(c.status, 403, 'capture diagnostics are for administrators')
  USERS.schooladmin = { role: 'SCHOOL_ADMIN', schoolId: 'SCH-T1', classId: null }
  const a = await get('schooladmin', '/api/analytics/capture')
  assert.equal(a.status, 200)
  assert.equal(a.body.latency.median, 60, 'fixture rows sync an hour after capture')
  // all fixture check-ins sync an hour later, except the one an earlier test corrected 16 hours on
  assert.equal(a.body.bins.find((b) => b.label === '4–24 hours').count, 1)
  assert.equal(a.body.bins.find((b) => b.label === '1–4 hours').count, a.body.checkins - 1)
  assert.equal(a.body.devices.length, 6)
})

test('API: rules are per school, previewable, and change the flags', async () => {
  const d = await get('head', '/api/rules')
  assert.equal(d.body.isDefault, true)
  const before = (await get('head', '/api/analytics/flags')).body.flags.length
  const preview = (await get('head', '/api/analytics/flags?termRateBelow=50&windowAbsences=15&consecutive=10&windowDays=30')).body.flags.length
  assert.ok(preview < before, `stricter rules flag fewer (${preview} vs ${before})`)

  assert.equal((await send('teacher', 'PUT', '/api/rules', { rules: d.body.rules })).status, 403)
  assert.equal((await send('other', 'PUT', '/api/rules', { schoolId: 'SCH-T1', rules: d.body.rules })).status, 403)
  const put = await send('head', 'PUT', '/api/rules', { rules: { windowDays: 30, windowAbsences: 15, consecutive: 10, termRateBelow: 50 } })
  assert.equal(put.status, 200)
  const after = await get('head', '/api/analytics/flags')
  assert.equal(after.body.flags.length, preview)
  assert.equal(after.body.rules.termRateBelow, 50)
  assert.equal((await get('head', '/api/rules')).body.isDefault, false)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rule_changes')).rows[0].n, 1)
  // the engine applies them too
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const stored = (await db.query(`SELECT count(*)::int AS n FROM learner_state WHERE school_id = 'SCH-T1' AND severity IS NOT NULL`)).rows[0].n
  assert.equal(stored, preview)
})

test('a corrected gender re-summarises that learner\'s days', async () => {
  await db.query('DELETE FROM att_dirty')
  await db.tx((t) => applyLearners(t, 'SCH-T1', [{ student_id: 'T-F2-03', class_id: 'T-F2', admission_no: 'T-F2-03', gender: 'X', name: 'Learner 2-3', status: 'ACTIVE', consent: 'GRANTED', version: 2 }]))
  const n = (await db.query('SELECT count(*)::int AS n FROM att_dirty')).rows[0].n
  assert.equal(n, (await db.query(`SELECT count(DISTINCT date)::int AS n FROM attendance_records WHERE student_id = 'T-F2-03'`)).rows[0].n)
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const g = (await db.query(`SELECT count(*)::int AS n FROM att_daily WHERE school_id = 'SCH-T1' AND gender = 'X'`)).rows[0].n
  assert.ok(g > 0)
})

test('API: insights carry an action, a method and chart data; follow-up is shared and lapses if it worsens', async () => {
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const list = (await get('head', '/api/insights?limit=100')).body
  assert.ok(list.insights.length >= 3)
  for (const i of list.insights) {
    assert.ok(['attendance', 'learners', 'data'].includes(i.theme), i.type)
    assert.ok(i.short && i.action && i.why, `explained: ${i.type}`)
    assert.ok(i.evidence.visual?.kind, `chart data: ${i.type}`)
    assert.equal(i.status, 'OPEN')
  }
  const top = list.insights[0]
  const key = encodeURIComponent(top.key)

  assert.equal((await send('head', 'POST', `/api/insights/${key}/status`, { status: 'DISMISSED' })).status, 400, 'a dismissal needs a reason')
  assert.equal((await send('other', 'POST', `/api/insights/${key}/status`, { status: 'ACKNOWLEDGED' })).status, 403)
  const ack = await send('head', 'POST', `/api/insights/${key}/status`, { status: 'ACKNOWLEDGED', note: 'Calling families today' })
  assert.equal(ack.body.insight.status, 'ACKNOWLEDGED')
  // another person at the school sees it
  USERS.head2 = { role: 'HEAD_TEACHER', schoolId: 'SCH-T1', classId: null }
  const seen = (await get('head2', '/api/insights?limit=100')).body.insights.find((i) => i.key === top.key)
  assert.equal(seen.status, 'ACKNOWLEDGED')
  assert.equal(seen.statusNote, 'Calling families today')

  await send('head', 'POST', `/api/insights/${key}/status`, { status: 'DISMISSED', note: 'Known: exam week' })
  assert.ok(!(await get('head', '/api/insights?limit=100')).body.insights.some((i) => i.key === top.key), 'dismissed is hidden')
  assert.ok((await get('head', '/api/insights?include=dismissed')).body.insights.some((i) => i.key === top.key))
  const detail = (await get('head', `/api/insights/${key}`)).body
  assert.deepEqual(detail.history.map((h) => h.status), ['DISMISSED', 'ACKNOWLEDGED'])

  // it gets worse: the dismissal lapses
  if (top.severity !== 'HIGH') {
    await db.query(`UPDATE insights SET severity = 'HIGH' WHERE key = $1`, [top.key])
    const back = (await get('head', '/api/insights?limit=100')).body.insights.find((i) => i.key === top.key)
    assert.equal(back.status, 'OPEN')
    assert.equal(back.resurfaced, true)
  } else {
    await db.query(`UPDATE insight_status SET severity_at = 'MEDIUM' WHERE key = $1`, [top.key])
    const back = (await get('head', '/api/insights?limit=100')).body.insights.find((i) => i.key === top.key)
    assert.equal(back.resurfaced, true)
  }
  // when the finding goes away, its follow-up ends with it
  await db.query(`DELETE FROM insights WHERE key = $1`, [top.key])
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const stale = await db.query(`SELECT 1 FROM insight_status s WHERE NOT EXISTS (SELECT 1 FROM insights i WHERE i.key = s.key)`)
  assert.equal(stale.rows.length, 0)
})

test('API: the pulse says how attendance is going and what needs doing', async () => {
  const p = (await get('head', '/api/insights-pulse')).body
  assert.match(p.headline, /^Attendance at Test Secondary is \d+\.\d% this week/)
  assert.ok(['concern', 'watch', 'good'].includes(p.mood))
  assert.equal(p.kpis.length, 4)
  assert.ok(p.kpis[0].spark.length >= 5)
  const t = (await get('teacher', '/api/insights-pulse')).body
  assert.match(t.headline, /^Attendance at Form 3 is/)
  assert.equal((await get('other', '/api/insights-pulse')).status, 404)
})

test('API: counsellors are refused insights, series, learner lists and the explorer', async () => {
  USERS.counsellor = { role: 'COUNSELLOR', schoolId: 'SCH-T1', classId: null }
  const key = encodeURIComponent((await get('head', '/api/insights')).body.insights[0].key)
  for (const path of ['/api/insights', `/api/insights/${key}`, '/api/insights-pulse', '/api/analytics/series', '/api/analytics/learners', '/api/analytics/status', '/api/analytics/explore', '/api/analytics/explore/follow_up'])
    assert.equal((await get('counsellor', path)).status, 403, path)
  assert.equal((await send('counsellor', 'POST', `/api/insights/${key}/status`, { status: 'ACKNOWLEDGED' })).status, 403)
  assert.equal((await get('counsellor', '/api/analytics/flags')).status, 200, 'the early-warning list stays')
})

test('API: a class teacher gets only their class, and shared findings are read-only', async () => {
  // an earlier test loosened the absence rules: back to the defaults, so there are whole-school findings
  await db.query('DELETE FROM school_rules')
  await runSchool(db, 'SCH-T1', { today: TODAY })
  USERS.teacher5 = { role: 'CLASS_TEACHER', schoolId: 'SCH-T1', classId: 'T-F5' }
  const all = (await get('head', '/api/insights?limit=200&include=all')).body.insights
  const seen = (await get('teacher5', '/api/insights?limit=200&include=all')).body.insights
  const others = ['Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 6']
  for (const i of seen) {
    assert.deepEqual(i.classIds, ['T-F5'], i.key)
    const text = JSON.stringify([i.title, i.body, i.short, i.action, i.evidence])
    assert.ok(!others.some((c) => text.includes(c)), `${i.key} names another class`)
  }
  const shared = seen.find((i) => i.type === 'missing_registers')
  assert.ok(shared?.shared, 'their missing registers are still shown to them')
  assert.match(shared.body, /Form 5 \(3 days\)/)

  const key = encodeURIComponent(shared.key)
  assert.equal((await send('teacher5', 'POST', `/api/insights/${key}/status`, { status: 'DISMISSED', note: 'x' })).status, 403)
  await send('head', 'POST', `/api/insights/${key}/status`, { status: 'ACKNOWLEDGED', note: 'Form 2 phone is broken' })
  const detail = (await get('teacher5', `/api/insights/${key}`)).body
  assert.deepEqual(detail.history, [])
  assert.equal(detail.insight.statusNote, null)

  const wide = all.find((i) => !i.classId && i.type === 'chronic')
  assert.ok(wide, 'there is a whole-school finding')
  assert.ok(!seen.some((i) => i.key === wide.key))
  assert.equal((await get('teacher5', `/api/insights/${encodeURIComponent(wide.key)}`)).status, 403)

  USERS.unassigned = { role: 'CLASS_TEACHER', schoolId: 'SCH-T1', classId: null }
  assert.equal((await get('unassigned', '/api/insights')).status, 403, 'no class must not mean every class')
})

test('API: every question can be asked, narrowed and adjusted', async () => {
  const meta = (await get('head', '/api/analytics/explore')).body
  assert.equal(meta.questions.length, 8)
  assert.equal(meta.classes.length, 6)
  for (const q of meta.questions)
    for (const query of ['', '?period=week', q.wholeSchool ? '?period=month' : '?classId=T-F5&period=month']) {
      const r = await get('head', `/api/analytics/explore/${q.id}${query}`)
      assert.equal(r.status, 200, `${q.id}${query}`)
      assert.ok(r.body.headline && r.body.how, q.id)
      assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(r.body)), `${q.id}${query}`)
    }

  const low = (await get('head', '/api/analytics/explore/below?line=60')).body.table?.rows.length ?? 0
  const high = (await get('head', '/api/analytics/explore/below?line=99')).body.table.rows.length
  assert.ok(high > low, `a higher line finds more learners (${high} vs ${low})`)

  const worse = (await get('head', '/api/analytics/explore/whatif?rate=60')).body
  const better = (await get('head', '/api/analytics/explore/whatif?rate=100')).body
  assert.ok(better.visual.projected > worse.visual.projected)
  assert.equal((await get('head', '/api/analytics/explore/whatif?rate=5000')).body.settings.rate, 100, 'settings are held to their range')

  const reg = (await get('head', '/api/analytics/explore/registers?classId=T-F5')).body
  assert.match(reg.headline, /^3 registers are missing in Form 5/)
  assert.equal((await get('head', '/api/analytics/explore/nope')).status, 404)
  assert.equal((await get('head', '/api/analytics/explore/follow_up?classId=NOPE')).status, 404)
  assert.equal((await get('other', '/api/analytics/explore/follow_up?schoolId=SCH-T1')).status, 403)
})

test('API: a class teacher can only ask about their own class', async () => {
  const meta = (await get('teacher', '/api/analytics/explore')).body
  assert.deepEqual(meta.classes.map((c) => c.id), ['T-F3'])
  assert.ok(!meta.questions.some((q) => q.id === 'classes'))
  assert.equal((await get('teacher', '/api/analytics/explore/classes')).status, 404)
  assert.equal((await get('teacher', '/api/analytics/explore/follow_up?classId=T-F1')).status, 403)
  const rows = (await get('teacher', '/api/analytics/explore/below?line=99')).body.table.rows
  assert.ok(rows.length && rows.every((r) => r.cells[1] === 'Form 3'))
})

test('API: a class teacher is never sent school-wide attendance', async () => {
  const mine = (await get('teacher', '/api/analytics/classes/T-F3')).body
  assert.equal(mine.compareSchool, false)
  assert.ok(mine.weekly.length && mine.weekly.every((w) => w.schoolRate === null && w.classRate !== null))
  const head = (await get('head', '/api/analytics/classes/T-F3')).body
  assert.equal(head.compareSchool, true)
  assert.ok(head.weekly.every((w) => w.schoolRate !== null))

  // a finding that compares their class with the school is not theirs to see
  await db.query(`INSERT INTO insights (key, school_id, class_id, class_ids, type, severity, score, title, body, evidence, as_of)
                  VALUES ('class_outlier:SCH-T1:T-F3','SCH-T1','T-F3','{T-F3}','class_outlier','MEDIUM',999,'Form 3 is well below the rest of the school','x','{"median": 94}',$1)`, [TODAY])
  const key = encodeURIComponent('class_outlier:SCH-T1:T-F3')
  assert.ok(!(await get('teacher', '/api/insights?limit=200&include=all')).body.insights.some((i) => i.type === 'class_outlier'))
  assert.equal((await get('teacher', `/api/insights/${key}`)).status, 403)
  assert.equal((await get('head', `/api/insights/${key}`)).status, 200)
  await db.query(`DELETE FROM insights WHERE key = 'class_outlier:SCH-T1:T-F3'`)
})

test('API: counsellors cannot widen the flag list by trying other rules', async () => {
  assert.equal((await get('counsellor', '/api/analytics/flags?termRateBelow=99&windowAbsences=1')).status, 403)
  assert.equal((await get('counsellor', '/api/analytics/flags')).status, 200)
  assert.equal((await get('head', '/api/analytics/flags?termRateBelow=99')).status, 200)
})

test('a learner never yet marked is not reported as a possible dropout', async () => {
  await db.tx((t) => applyLearners(t, 'SCH-T1', [{ student_id: 'T-F2-NEW', class_id: 'T-F2', admission_no: 'NEW', gender: 'F', name: 'New Starter', status: 'ACTIVE', consent: 'GRANTED', version: 1 }]))
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const ls = (await db.query(`SELECT severity FROM learner_state WHERE student_id = 'T-F2-NEW'`)).rows[0]
  assert.equal(ls.severity, null)
  const { rows } = await db.query(`SELECT evidence FROM insights WHERE type = 'silent_dropout'`)
  assert.ok(!JSON.stringify(rows).includes('T-F2-NEW'))
})

test('a calendar holding only a future term keeps synced registers visible', async () => {
  await db.query('UPDATE school_calendar SET starts_on = $1, ends_on = $2 WHERE school_id IS NULL', ['2027-01-04', '2027-04-02'])
  try {
    const out = await runSchool(db, 'SCH-T1', { today: TODAY })
    assert.ok(out.asOf, 'still analysed')
    assert.ok(out.insights >= 1)
  } finally {
    await db.query('UPDATE school_calendar SET starts_on = $1, ends_on = $2 WHERE school_id IS NULL', [TERM.start, TERM.end])
    await runSchool(db, 'SCH-T1', { today: TODAY })
  }
})

test('a class created on the hub after the first sync reaches the dashboard', async () => {
  const classes = [{ class_id: 'O-F1', name: 'Form 1', form: 1, stream: '' }]
  const learners = []
  const hub = {
    async get(path) {
      if (path.includes('/catalog')) return { classes, students: learners, directory_seq: '1' }
      if (path.includes('/directory/changes')) return { changes: learners.map((record) => ({ record })), next_after: '2', has_more: false }
      if (path.includes('/attendance/changes')) return { records: [], next_cursor: null, has_more: false }
      return { events: [], next_after: '0', has_more: false }
    },
  }
  const school = { school_id: 'SCH-OTHER', hub_school_id: 'T2' }
  await syncSchool(db, hub, school)
  classes.push({ class_id: 'O-F2', name: 'Form 2', form: 2, stream: '' })
  learners.push({ student_id: 'O-1', class_id: 'O-F2', admission_no: '1', gender: 'M', name: 'Joiner', status: 'ACTIVE', consent: 'GRANTED', version: 1 })
  const out = await syncSchool(db, hub, school)
  assert.deepEqual(out.errors, [])
  const { rows } = await db.query(`SELECT class_id FROM hub_classes WHERE school_id = 'SCH-OTHER' ORDER BY class_id`)
  assert.deepEqual(rows.map((r) => r.class_id), ['O-F1', 'O-F2'])
})

test('a set-aside card comes back when a new learner joins it', async () => {
  const mark = (id, date, status) => ({ date, student_id: id, class_id: 'T-F1', status, capture_method: null, captured_at: `${date}T05:00:00Z`, synced_at: `${date}T23:30:00Z`, client_mutation_id: `${id}-${date}-gone`, capture_device_id: 'DEV-T-F1' })
  const days = (await db.query(`SELECT DISTINCT date::text AS d FROM attendance_records WHERE class_id = 'T-F1' AND date <= $1 ORDER BY d DESC LIMIT 12`, [TODAY])).rows.map((r) => r.d)
  const goneFor = (id) => db.tx((t) => applyAttendance(t, 'SCH-T1', days.map((d) => mark(id, d, 'ABSENT'))))
  await goneFor('T-F1-05')
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const key = 'silent_dropout:SCH-T1:T-F1'
  const url = `/api/insights/${encodeURIComponent(key)}`
  assert.equal((await send('head', 'POST', `${url}/status`, { status: 'DISMISSED', note: 'Transferred' })).status, 200)
  await runSchool(db, 'SCH-T1', { today: TODAY })
  assert.equal((await get('head', url)).body.insight.status, 'DISMISSED', 'stays set aside while unchanged')

  await goneFor('T-F1-06')
  await runSchool(db, 'SCH-T1', { today: TODAY })
  const after = (await get('head', url)).body
  assert.equal(after.insight.status, 'OPEN')
  assert.equal(after.history[0].actor, 'ConnectEd')
})

test('today is not counted as missing while registers are still arriving', async () => {
  const day = '2026-11-13'
  await db.tx((t) => applyAttendance(t, 'SCH-T1', [{ date: day, student_id: 'T-F2-01', class_id: 'T-F2', status: 'PRESENT', capture_method: 'QR', captured_at: `${day}T05:00:00Z`, synced_at: `${day}T05:01:00Z`, client_mutation_id: 'early', capture_device_id: 'DEV-T-F2' }]))
  await runSchool(db, 'SCH-T1', { today: day })
  const early = express()
  early.use((req, _res, next) => next())
  registerAnalyticsRoutes(early, { db, requireUser: () => (req, _res, next) => ((req.user = USERS.head), next()), HttpError, today: () => day })
  const s = await new Promise((r) => { const x = early.listen(0, () => r(x)) })
  try {
    const o = await (await fetch(`http://127.0.0.1:${s.address().port}/api/analytics/overview`)).json()
    assert.equal(o.lastDay.date, day)
    assert.equal(o.lastDay.expected, o.lastDay.registers)
    const reg = await (await fetch(`http://127.0.0.1:${s.address().port}/api/analytics/classes/T-F1`)).json()
    assert.ok(!reg.missingDays.includes(day))
  } finally {
    s.close()
  }
})
