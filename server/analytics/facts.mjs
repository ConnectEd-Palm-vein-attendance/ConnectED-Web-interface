/*
 * Loads everything the detectors look at for one school into plain objects. Detectors never
 * touch the database, which is what lets them be tested on planted patterns.
 */
import { addDays } from './dates.mjs'
import { loadCalendar, makeCalendar } from './calendar.mjs'
import { sanitizeRules } from '../../src/data/rules.ts'

/** The school's absence rules, or null to use the defaults. */
export async function loadRules(db, schoolId) {
  const r = (
    await db.query(
      `SELECT window_days AS "windowDays", window_absences AS "windowAbsences", consecutive, term_rate_below AS "termRateBelow"
         FROM school_rules WHERE school_id = $1`,
      [schoolId],
    )
  ).rows[0]
  return r ? sanitizeRules(r) : null
}

const FALLBACK_DAYS = 98 // 14 weeks of history when no term is configured

/**
 * Decide the period under analysis: the current term up to `today` when the calendar is set,
 * otherwise the last 14 weeks up to the latest day with data.
 */
export async function loadFacts(db, schoolId, { today }) {
  const school = (
    await db.query('SELECT school_id AS id, name, county, constituency, ward FROM schools WHERE school_id = $1', [schoolId])
  ).rows[0]
  if (!school) return null
  const cal = makeCalendar(await loadCalendar(db, schoolId))

  let from, asOf, schoolDays, term = null
  const current = cal.periodFor(today)
  if (current) {
    term = current.term
    schoolDays = current.days
    from = term.start
    asOf = schoolDays.at(-1)
  } else {
    // no term has started yet: carry on as if none were set, so synced registers stay visible
    const latest = (
      await db.query('SELECT max(date)::text AS d FROM att_daily WHERE school_id = $1 AND date <= $2', [schoolId, today])
    ).rows[0]?.d
    if (!latest) return null
    asOf = latest
    from = addDays(asOf, -FALLBACK_DAYS)
  }

  const [rules, classes, learners, daily, marks, reasons, devices, batches] = await Promise.all([
    loadRules(db, schoolId),
    db.query(
      `SELECT c.class_id AS id, c.name, c.form, count(l.student_id)::int AS active
         FROM hub_classes c LEFT JOIN learners l ON l.class_id = c.class_id AND l.status = 'ACTIVE'
        WHERE c.school_id = $1 GROUP BY c.class_id, c.name, c.form ORDER BY c.form NULLS LAST, c.name`,
      [schoolId],
    ),
    db.query(
      `SELECT student_id AS id, class_id AS "classId", name, gender, status, admission_no AS "admissionNo" FROM learners WHERE school_id = $1`,
      [schoolId],
    ),
    db.query(
      `SELECT class_id AS "classId", date::text AS date, gender, marked, present, late, absent
         FROM att_daily WHERE school_id = $1 AND date BETWEEN $2 AND $3 ORDER BY date`,
      [schoolId, from, asOf],
    ),
    db.query(
      `SELECT student_id AS id, date::text AS date, status FROM attendance_records
        WHERE school_id = $1 AND date BETWEEN $2 AND $3 ORDER BY student_id, date`,
      [schoolId, from, asOf],
    ),
    db.query(
      `SELECT date::text AS date, class_id AS "classId", COALESCE(reason_code, 'UNKNOWN') AS code, count(*)::int AS n
         FROM attendance_records WHERE school_id = $1 AND status = 'ABSENT' AND date BETWEEN $2 AND $3
        GROUP BY 1, 2, 3`,
      [schoolId, from, asOf],
    ),
    db.query(
      `SELECT capture_device_id AS "deviceId", array_agg(DISTINCT class_id) AS "classIds", max(date)::text AS "lastCapture"
         FROM attendance_records WHERE school_id = $1 AND date BETWEEN $2 AND $3 GROUP BY capture_device_id`,
      [schoolId, from, asOf],
    ),
    db.query(
      `SELECT device_id AS "deviceId", count(*)::int AS batches, max(received_at) AS "lastBatchAt",
              sum(accepted)::int AS accepted, sum(rejected)::int AS rejected,
              sum(accepted) FILTER (WHERE received_at >= ($2::date - 7))::int AS "accepted7d",
              sum(rejected) FILTER (WHERE received_at >= ($2::date - 7))::int AS "rejected7d"
         FROM sync_batches WHERE school_id = $1 AND received_at >= $3::date AND received_at < ($2::date + 1)
        GROUP BY device_id`,
      [schoolId, asOf, from],
    ),
  ])

  // Without a calendar, the school days are the days registers came in.
  if (!current) schoolDays = [...new Set(daily.rows.map((r) => r.date))].sort()

  const marksBy = new Map()
  for (const m of marks.rows) {
    let arr = marksBy.get(m.id)
    if (!arr) marksBy.set(m.id, (arr = []))
    arr.push({ date: m.date, status: m.status })
  }

  return {
    school,
    rules,
    today,
    term,
    asOf,
    period: { from, to: asOf, term: term ? { name: term.name, start: term.start, end: term.end } : null },
    calendarConfigured: Boolean(current),
    schoolDays,
    remainingSchoolDays: term && term.end > asOf ? cal.schoolDays(addDays(asOf, 1), term.end) : [],
    classes: classes.rows,
    learners: learners.rows,
    daily: daily.rows,
    marks: marksBy,
    reasons: reasons.rows,
    devices: devices.rows,
    batches: batches.rows.map((b) => ({ ...b, lastBatchAt: new Date(b.lastBatchAt).toISOString() })),
  }
}

/** Daily totals per school across the network, for the system-wide view. */
export async function loadNetworkFacts(db, { today }) {
  const national = (
    await db.query(
      `SELECT kind, name, starts_on::text AS start, ends_on::text AS "end" FROM school_calendar WHERE school_id IS NULL ORDER BY starts_on`,
    )
  ).rows
  const cal = makeCalendar(national)
  let from, upTo
  const current = cal.periodFor(today)
  if (current) {
    from = current.term.start
    upTo = current.days.at(-1)
  } else {
    const latest = (await db.query('SELECT max(date)::text AS d FROM att_daily WHERE date <= $1', [today])).rows[0]?.d
    if (!latest) return null
    from = addDays(latest, -FALLBACK_DAYS)
    upTo = latest
  }
  const { rows } = await db.query(
    `SELECT a.school_id AS "schoolId", s.name, s.county, a.date::text AS date,
            sum(a.marked)::int AS marked, sum(a.present)::int AS present, sum(a.late)::int AS late, sum(a.absent)::int AS absent
       FROM att_daily a JOIN schools s ON s.school_id = a.school_id
      WHERE a.date BETWEEN $1 AND $2
      GROUP BY a.school_id, s.name, s.county, a.date ORDER BY a.date`,
    [from, upTo],
  )
  if (rows.length === 0) return null
  const schools = (await db.query('SELECT count(*)::int AS n FROM schools WHERE hub_school_id IS NOT NULL')).rows[0].n
  const days = [...new Set(rows.map((r) => r.date))].sort()
  return { today, asOf: days.at(-1), period: { from, to: days.at(-1) }, days, rows, schools: Math.max(schools, new Set(rows.map((r) => r.schoolId)).size) }
}
