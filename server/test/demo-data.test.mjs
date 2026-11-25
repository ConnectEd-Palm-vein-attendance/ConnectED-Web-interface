import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './pglite.mjs'
import { clearDemo, loadDemo } from '../demo-data.mjs'
import { runAll } from '../analytics/engine.mjs'

const TODAY = '2026-11-19'
const quiet = { info() {}, warn() {}, error() {} }

test('the test data loads, every planted pattern is found, and --clear removes it all', async () => {
  const db = await testDb()
  try {
    await db.query(`INSERT INTO schools (school_id, name, county) VALUES ('SCH-0002', 'Baraka Primary School', 'Kitui') ON CONFLICT DO NOTHING`)
    await db.query(`INSERT INTO school_calendar (school_id, kind, name, starts_on, ends_on) VALUES ('SCH-0001', 'CLOSURE', 'Real closure', '2026-03-02', '2026-03-02')`)
    await loadDemo(db, { today: TODAY, log() {} })
    await runAll(db, { today: TODAY, log: quiet })
    const ins = (await db.query(`SELECT type, school_id, class_id FROM insights`)).rows
    const has = (type, school, cls) => ins.some((i) => i.type === type && i.school_id === school && (cls === undefined || i.class_id === cls))
    assert.ok(has('silent_dropout', 'SCH-0001', 'CLS-G5'), 'dropout in Grade 5')
    assert.ok(has('weekday_pattern', 'SCH-0001'), 'Monday absences')
    assert.ok(has('week_change', 'SCH-0001', 'CLS-G3') || has('day_anomaly', 'SCH-0001'), 'Grade 3 crash')
    assert.ok(has('missing_registers', 'SCH-0001'), 'Grade 7 missing registers')
    assert.ok(has('perfect_register', 'SCH-0001', 'CLS-G2'), 'Grade 2 perfect register')
    assert.ok(has('chronic', 'SCH-0001'), 'Grade 8 chronic absence')
    assert.ok(has('sync_rejections', 'SCH-0001') || has('device_silent', 'SCH-0001'), 'late phone')
    assert.ok(has('silent_dropout', 'SCH-0002', 'CLS-B-G4'), 'Baraka dropout')
    assert.ok(!has('missing_registers', 'SCH-0002'), 'Baraka sends every register')

    await clearDemo(db)
    await runAll(db, { today: TODAY, log: quiet })
    for (const t of ['attendance_records', 'learners', 'sync_batches', 'att_daily', 'learner_state', 'insights'])
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} emptied`)
    assert.deepEqual((await db.query(`SELECT name FROM school_calendar`)).rows, [{ name: 'Real closure' }], 'only test dates removed')
  } finally {
    await db.close()
  }
})
