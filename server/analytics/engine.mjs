/*
 * The analytics run, per school:
 *
 *   1. refresh the daily summaries for the days that changed       (rollup.mjs)
 *   2. load the period's facts                                      (facts.mjs)
 *   3. compute every learner's state and run the detectors          (detectors/)
 *   4. rank and word the findings                                    (rank.mjs, narrate.mjs)
 *   5. store learner states and insights in one transaction
 *
 * then once across all schools for the network view. `analyseSchool` is steps 3–4 with no
 * database, which is what the tests drive. A background loop runs schools whose attendance
 * changed (att_dirty) or whose last run is stale, so a new day is reflected even with no sync.
 */
import { refreshRollup } from './rollup.mjs'
import { loadFacts, loadNetworkFacts } from './facts.mjs'
import { todayInNairobi } from './dates.mjs'
import { rank } from './rank.mjs'
import { narrate } from './narrate.mjs'
import { explain, explainNetwork } from './explain.mjs'
import { buildContext, DEFAULT_CONFIG } from './detectors/context.mjs'
import { classOutlier, dayAnomaly, projection, trend, weekChange, weekdayEffect } from './detectors/school.mjs'
import { chronic, learnerStates, silentDropout, weekdayPattern } from './detectors/learners.mjs'
import { deviceSilence, missingRegisters, perfectRegisters, syncRejections } from './detectors/dataTrust.mjs'
import { networkChange, schoolOutlier } from './detectors/network.mjs'

export const SCHOOL_DETECTORS = [weekChange, trend, dayAnomaly, weekdayEffect, classOutlier, projection, missingRegisters, perfectRegisters, deviceSilence, syncRejections]
export const LEARNER_DETECTORS = [silentDropout, chronic, weekdayPattern]

/** Pure: facts in, learner states and worded, ranked insights out. */
export function analyseSchool(facts, config = DEFAULT_CONFIG) {
  const ctx = buildContext(facts, config)
  const states = learnerStates(ctx)
  const findings = [...SCHOOL_DETECTORS.flatMap((d) => d(ctx)), ...LEARNER_DETECTORS.flatMap((d) => d(ctx, states))]
  return { ctx, states, insights: rank(findings).map(narrate).map((i) => ({ ...i, ...explain(ctx, i) })) }
}

export function analyseNetwork(facts) {
  return rank([...networkChange(facts), ...schoolOutlier(facts)])
    .map(narrate)
    .map((i) => ({ ...i, ...explainNetwork(facts, i) }))
}

const insightRow = (i, asOf) => ({
  key: i.key,
  school_id: i.schoolId,
  class_id: i.classId,
  class_ids: i.classIds,
  student_id: i.studentId,
  type: i.type,
  severity: i.severity,
  score: i.score,
  title: i.title,
  body: i.body,
  evidence: { ...i.evidence, affected: i.affected, confidence: i.confidence, visual: i.visual ?? null, ...(i.related ? { related: i.related.map((r) => r.type) } : {}) },
  theme: i.theme ?? null,
  short: i.short ?? null,
  action: i.action ?? null,
  why: i.why ?? null,
  link: i.link,
  period_start: i.period?.start ?? null,
  period_end: i.period?.end ?? null,
  as_of: asOf,
})

/** Who a grouped finding is about: learners, or classes with registers missing. */
const membersOf = (evidence) => [...(evidence?.learners ?? []).map((l) => l.studentId), ...(evidence?.byClass ?? []).map((c) => c.classId ?? c.key)].filter(Boolean)

/**
 * "Set aside" answers for what the card said then. If it now covers someone new, or counts more
 * learners than before, reopen it: its severity may already be the highest there is.
 */
async function reopenGrown(t, rows) {
  if (!rows.length) return
  const before = (
    await t.query(`SELECT i.key, i.evidence FROM insights i JOIN insight_status s ON s.key = i.key WHERE s.status = 'DISMISSED' AND i.key = ANY($1::text[])`, [rows.map((r) => r.key)])
  ).rows
  for (const old of before) {
    const now = rows.find((r) => r.key === old.key)
    const known = new Set(membersOf(old.evidence))
    const joined = membersOf(now.evidence).some((m) => !known.has(m))
    const more = now.type === 'chronic' && now.evidence.count > old.evidence.count
    if (!joined && !more) continue
    await t.query('DELETE FROM insight_status WHERE key = $1', [old.key])
    await t.query('INSERT INTO insight_events (key, school_id, status, note, actor) VALUES ($1,$2,$3,$4,$5)', [
      old.key,
      now.school_id,
      'OPEN',
      'Reopened automatically: it now covers someone new.',
      'ConnectEd',
    ])
  }
}

async function storeInsights(t, schoolId, insights, asOf) {
  const rows = insights.map((i) => insightRow(i, asOf))
  await reopenGrown(t, rows)
  if (rows.length)
    await t.query(
      `INSERT INTO insights (key, school_id, class_id, class_ids, student_id, type, severity, score, title, body, evidence, link, period_start, period_end, as_of, theme, short, action, why, updated_at)
       SELECT x.key, x.school_id, x.class_id, COALESCE(x.class_ids, '{}'), x.student_id, x.type, x.severity, x.score, x.title, x.body, x.evidence, x.link, x.period_start, x.period_end, x.as_of,
              x.theme, x.short, x.action, x.why, now()
         FROM jsonb_to_recordset($1::jsonb) AS x(key text, school_id text, class_id text, class_ids text[], student_id text, type text, severity text, score double precision,
                                               title text, body text, evidence jsonb, link text, period_start date, period_end date, as_of date,
                                               theme text, short text, action text, why text)
       ON CONFLICT (key) DO UPDATE SET
         school_id = EXCLUDED.school_id, class_id = EXCLUDED.class_id, class_ids = EXCLUDED.class_ids, student_id = EXCLUDED.student_id,
         theme = EXCLUDED.theme, short = EXCLUDED.short, action = EXCLUDED.action, why = EXCLUDED.why,
         severity = EXCLUDED.severity, score = EXCLUDED.score, title = EXCLUDED.title, body = EXCLUDED.body, evidence = EXCLUDED.evidence,
         link = EXCLUDED.link, period_start = EXCLUDED.period_start, period_end = EXCLUDED.period_end, as_of = EXCLUDED.as_of, updated_at = now()`,
      [JSON.stringify(rows)],
    )
  // what no longer holds is removed, so the list is always "true as of now"
  await t.query(`DELETE FROM insights WHERE school_id IS NOT DISTINCT FROM $1 AND NOT (key = ANY($2::text[]))`, [schoolId, rows.map((r) => r.key)])
  // a finding that went away ends its follow-up; if it returns, it starts open again
  await t.query(`DELETE FROM insight_status WHERE school_id IS NOT DISTINCT FROM $1 AND NOT (key = ANY($2::text[]))`, [schoolId, rows.map((r) => r.key)])
}

async function storeStates(t, schoolId, states, asOf) {
  await t.query('DELETE FROM learner_state WHERE school_id = $1', [schoolId])
  if (states.length === 0) return
  await t.query(
    `INSERT INTO learner_state (student_id, school_id, class_id, as_of, days_marked, rate_term, rate_recent, rate_prior, window_absences, absent_streak, last_present, weekday_absence, severity, reasons, updated_at)
     SELECT x.student_id, $1, x.class_id, $2, x.days_marked, x.rate_term, x.rate_recent, x.rate_prior, x.window_absences, x.absent_streak, x.last_present, x.weekday_absence, x.severity, x.reasons, now()
       FROM jsonb_to_recordset($3::jsonb) AS x(student_id text, class_id text, days_marked integer, rate_term double precision, rate_recent double precision, rate_prior double precision,
                                             window_absences integer, absent_streak integer, last_present date, weekday_absence jsonb, severity text, reasons jsonb)`,
    [
      schoolId,
      asOf,
      JSON.stringify(
        states.map((s) => ({
          student_id: s.studentId,
          class_id: s.classId,
          days_marked: s.daysMarked,
          rate_term: s.rateTerm,
          rate_recent: s.rateRecent,
          rate_prior: s.ratePrior,
          window_absences: s.windowAbsences,
          absent_streak: s.streak,
          last_present: s.lastPresent,
          weekday_absence: s.weekdayAbsence,
          severity: s.severity,
          reasons: s.reasons,
        })),
      ),
    ],
  )
}

async function noteRun(t, scope, { asOf = null, insights = 0, error = null }) {
  await t.query(
    `INSERT INTO analytics_runs (scope, last_run_at, as_of, insights, last_error) VALUES ($1, now(), $2, $3, $4)
     ON CONFLICT (scope) DO UPDATE SET last_run_at = now(), as_of = EXCLUDED.as_of, insights = EXCLUDED.insights, last_error = EXCLUDED.last_error`,
    [scope, asOf, insights, error],
  )
}

/** Counts changes to rules or calendars, so a run that started before one isn't recorded as fresh. */
const changes = new Map()
export const markStale = (schoolId = null) => changes.set(schoolId, (changes.get(schoolId) ?? 0) + 1)
const settingsStamp = (schoolId) => `${changes.get(null) ?? 0}/${changes.get(schoolId) ?? 0}`

export async function runSchool(db, schoolId, { today = todayInNairobi(), config = DEFAULT_CONFIG } = {}) {
  const stamp = settingsStamp(schoolId)
  await refreshRollup(db, schoolId)
  const facts = await loadFacts(db, schoolId, { today })
  if (!facts) {
    await db.tx(async (t) => {
      await storeInsights(t, schoolId, [], today)
      await noteRun(t, schoolId, {})
    })
    return { schoolId, asOf: null, insights: 0 }
  }
  const { states, insights } = analyseSchool(facts, config)
  await db.tx(async (t) => {
    await storeStates(t, schoolId, states, facts.asOf)
    await storeInsights(t, schoolId, insights, facts.asOf)
    if (settingsStamp(schoolId) === stamp) await noteRun(t, schoolId, { asOf: facts.asOf, insights: insights.length })
    else await t.query('DELETE FROM analytics_runs WHERE scope = $1', [schoolId])
  })
  return { schoolId, asOf: facts.asOf, insights: insights.length, learners: states.length }
}

export async function runNetwork(db, { today = todayInNairobi() } = {}) {
  const facts = await loadNetworkFacts(db, { today })
  const insights = facts ? analyseNetwork(facts) : []
  await db.tx(async (t) => {
    await storeInsights(t, null, insights, facts?.asOf ?? today)
    await noteRun(t, 'NETWORK', { asOf: facts?.asOf ?? null, insights: insights.length })
  })
  return { asOf: facts?.asOf ?? null, insights: insights.length }
}

let queue = Promise.resolve()
/** Run the given schools (default: all) and then the network. One run at a time, in turn. */
export function runAll(db, { today, schoolIds, log = console } = {}) {
  const run = queue.then(async () => {
    const ids = schoolIds ?? (await db.query('SELECT school_id FROM schools ORDER BY school_id')).rows.map((r) => r.school_id)
    const results = []
    for (const id of ids) {
      try {
        results.push(await runSchool(db, id, { today }))
      } catch (e) {
        log.warn(`analytics ${id}: ${e.message}`)
        await noteRun(db, id, { error: String(e.message).slice(0, 300) }).catch(() => {})
        results.push({ schoolId: id, error: e.message })
      }
    }
    let network
    try {
      network = await runNetwork(db, { today })
    } catch (e) {
      log.warn(`analytics network: ${e.message}`)
      network = { error: e.message }
    }
    return { schools: results, network }
  })
  queue = run.catch(() => {})
  return run
}

/** Schools with changed attendance, or not analysed in the last `staleMs`. */
export async function schoolsDue(db, staleMs) {
  const { rows } = await db.query(
    `SELECT s.school_id FROM schools s LEFT JOIN analytics_runs r ON r.scope = s.school_id
      WHERE r.last_run_at IS NULL OR r.last_run_at < now() - ($1 * interval '1 millisecond')
         OR EXISTS (SELECT 1 FROM att_dirty d WHERE d.school_id = s.school_id)
      ORDER BY s.school_id`,
    [staleMs],
  )
  return rows.map((r) => r.school_id)
}

export function startAnalyticsLoop(db, { intervalMs = 60_000, staleMs = 30 * 60_000, log = console } = {}) {
  let stopped = false
  let timer
  const tick = async () => {
    try {
      const due = await schoolsDue(db, staleMs)
      if (due.length) await runAll(db, { schoolIds: due, log })
    } catch (e) {
      log.warn(`analytics loop: ${e.message}`)
    }
    if (!stopped) {
      timer = setTimeout(tick, intervalMs)
      timer.unref?.()
    }
  }
  timer = setTimeout(tick, 3000)
  timer.unref?.()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
