/*
 * Analytics API. Scoping follows the rest of the server: a system administrator sees every
 * school and the network view; everyone else sees only their own school; a class teacher sees
 * only their class (teacherScope.mjs). Insights, analytics series and the explorer need a role
 * that may see the school overview, so counsellors are refused. All figures come from att_daily / learner_state / insights,
 * which the analytics engine keeps current.
 *
 *   GET    /api/insights                   ranked insights for the caller's scope (?include=active|dismissed|all, ?theme=)
 *   GET    /api/insights/:key              one insight with its follow-up history
 *   POST   /api/insights/:key/status       acknowledge, dismiss (with a note) or reopen it
 *   GET    /api/insights-pulse             one-sentence summary and the numbers behind it
 *   GET    /api/analytics/series           attendance over time, by day or week, optionally split
 *   GET    /api/analytics/learners         learner states (rates, streaks, flags)
 *   GET    /api/analytics/status           when the analytics last ran, and on what
 *   POST   /api/analytics/run              run now (administrators)
 *   GET    /api/analytics/availability     whether a school has synced registers to show
 *   GET    /api/analytics/overview         school (or class) overview; also the class list
 *   GET    /api/analytics/flags            the early-warning list
 *   GET    /api/analytics/classes/:id      one class's register
 *   GET    /api/analytics/learner/:id      one learner
 *   GET    /api/analytics/report           term report: per class and per learner
 *   GET    /api/analytics/capture          capture & sync diagnostics
 *   GET    /api/analytics/explore          the questions that can be asked, and the classes
 *   GET    /api/analytics/explore/:id      one answer (?classId, period, line, rate)
 *   GET    /api/rules                      the school's absence rules (defaults if never set)
 *   PUT    /api/rules                      change them (head teachers and administrators)
 *   GET    /api/calendar                   terms, holidays and closures that apply
 *   POST   /api/calendar                   add one (administrators)
 *   DELETE /api/calendar/:id               remove one (administrators)
 */
import { addDays, todayInNairobi, weekStart } from './dates.mjs'
import { markStale, runAll } from './engine.mjs'
import { classView, clearModelCache, flagsView, getModel, learnerView, overviewView, reportView, schoolModel } from './views.mjs'
import { captureView } from './capture.mjs'
import { answer, PERIODS, questionsFor } from './explore.mjs'
import { forClassTeacher } from './teacherScope.mjs'
import { DEFAULT_RULES, RULE_LIMITS, sanitizeRules } from '../../src/data/rules.ts'
import { loadRules } from './facts.mjs'
import { can } from '../../src/data/roles.ts'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const ADMINS = ['SYSTEM_ADMIN', 'SCHOOL_ADMIN']

export function registerAnalyticsRoutes(app, { db, requireUser, HttpError, today = todayInNairobi }) {
  const bad = (m) => new HttpError(400, m)
  const forbidden = (m = "You can't do that.") => new HttpError(403, m)

  /** The school a request may look at (null = all schools, system administrators only). */
  function schoolScope(user, wanted) {
    if (user.role === 'SYSTEM_ADMIN') return wanted ? String(wanted) : null
    if (wanted && wanted !== user.schoolId) throw forbidden("This isn't your school.")
    return user.schoolId
  }
  const classScope = (user, wanted) => {
    if (user.role === 'CLASS_TEACHER') {
      if (!user.classId) throw forbidden('No class is assigned to your account yet.')
      if (wanted && wanted !== user.classId) throw forbidden("This isn't your class.")
      return user.classId
    }
    return wanted ? String(wanted) : null
  }
  const date = (v, name) => {
    if (v === undefined || v === '') return null
    if (!ISO.test(String(v))) throw bad(`${name} must be a date (YYYY-MM-DD).`)
    return String(v)
  }

  const SEV_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3 }
  const INSIGHT_COLS = `i.key, i.school_id AS "schoolId", s.name AS "schoolName", i.class_id AS "classId", i.class_ids AS "classIds", i.student_id AS "studentId",
              i.type, i.severity, i.score, i.title, i.body, i.evidence, i.link, i.theme, i.short, i.action, i.why,
              i.period_start::text AS "periodStart", i.period_end::text AS "periodEnd", i.as_of::text AS "asOf",
              i.first_seen_at AS "firstSeenAt", i.updated_at AS "updatedAt",
              st.status AS "statusRaw", st.severity_at AS "severityAt", st.note AS "statusNote", st.actor AS "statusBy", st.at AS "statusAt"`
  /** Follow-up status as seen now: a dismissal lapses if the finding has become more severe. */
  const withStatus = ({ statusRaw, severityAt, ...i }) => {
    const resurfaced = statusRaw === 'DISMISSED' && SEV_RANK[i.severity] > SEV_RANK[severityAt]
    return {
      ...i,
      theme: i.theme ?? 'attendance',
      short: i.short ?? i.title,
      status: !statusRaw || resurfaced ? 'OPEN' : statusRaw,
      resurfaced,
      statusNote: resurfaced ? null : i.statusNote,
      statusBy: resurfaced ? null : i.statusBy,
      statusAt: resurfaced ? null : i.statusAt,
    }
  }
  async function scopedInsights(user, q) {
    const schoolId = schoolScope(user, q.schoolId)
    const classId = classScope(user, q.classId)
    const { rows } = await db.query(
      `SELECT ${INSIGHT_COLS}
         FROM insights i LEFT JOIN schools s ON s.school_id = i.school_id LEFT JOIN insight_status st ON st.key = i.key
        WHERE ($1::text IS NULL OR i.school_id = $1)
          AND ($2::text IS NULL OR $2 = ANY(i.class_ids))
        ORDER BY (i.school_id IS NULL) DESC, i.score DESC, i.key`,
      [schoolId, classId],
    )
    const all = rows.map(withStatus)
    if (user.role !== 'CLASS_TEACHER') return { schoolId, classId, all }
    return { schoolId, classId, all: await teacherInsights(user, all) }
  }
  /** A class teacher gets their own class's view of each finding (see teacherScope.mjs). */
  async function teacherInsights(user, rows) {
    if (!rows.length) return []
    const model = await getModel(db, user.schoolId, { today: today() })
    return rows.map((i) => forClassTeacher(i, user.classId, model?.ctx)).filter(Boolean)
  }
  const needOverview = (user) => needArea(user, 'overview', 'attendance insights')

  app.get('/api/insights', requireUser(), async (req, res) => {
    needOverview(req.user)
    const { schoolId, classId, all } = await scopedInsights(req.user, req.query)
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 200)
    const include = String(req.query.include ?? 'active') // active = open + acknowledged
    const theme = req.query.theme ? String(req.query.theme) : null
    const insights = all
      .filter((i) => include === 'all' || (include === 'dismissed' ? i.status === 'DISMISSED' : i.status !== 'DISMISSED'))
      .filter((i) => !theme || i.theme === theme)
      .slice(0, limit)
    const counts = { open: 0, acknowledged: 0, dismissed: 0, high: 0, byTheme: { attendance: 0, learners: 0, data: 0 } }
    for (const i of all) {
      counts[i.status.toLowerCase()]++
      if (i.status !== 'DISMISSED') {
        if (i.severity === 'HIGH') counts.high++
        counts.byTheme[i.theme] = (counts.byTheme[i.theme] ?? 0) + 1
      }
    }
    const run = (await db.query('SELECT last_run_at AS "lastRunAt", as_of::text AS "asOf", last_error AS "lastError" FROM analytics_runs WHERE scope = $1', [schoolId ?? 'NETWORK'])).rows[0] ?? null
    const cal = await db.query(`SELECT 1 FROM school_calendar WHERE kind = 'TERM' AND (school_id IS NULL OR $1::text IS NULL OR school_id = $1) LIMIT 1`, [schoolId])
    res.json({ scope: { schoolId, classId }, run, calendarConfigured: cal.rows.length > 0, counts, insights })
  })

  /** Can this user see (and so act on) this insight? */
  async function visibleInsight(user, key) {
    needOverview(user)
    const { rows } = await db.query(
      `SELECT ${INSIGHT_COLS} FROM insights i LEFT JOIN schools s ON s.school_id = i.school_id LEFT JOIN insight_status st ON st.key = i.key WHERE i.key = $1`,
      [key],
    )
    const i = rows[0]
    if (!i) throw new HttpError(404, 'This insight no longer applies.')
    if (user.role !== 'SYSTEM_ADMIN') {
      if (i.schoolId !== user.schoolId) throw forbidden("This isn't your school.")
    }
    if (user.role !== 'CLASS_TEACHER') return withStatus(i)
    const [own] = await teacherInsights(user, [withStatus(i)])
    if (!own) throw forbidden('This is not about your class.')
    return own
  }

  app.get('/api/insights/:key', requireUser(), async (req, res) => {
    const i = await visibleInsight(req.user, req.params.key)
    const history = (
      await db.query(`SELECT status, note, actor, at FROM insight_events WHERE key = $1 ORDER BY at DESC, id DESC LIMIT 20`, [i.key])
    ).rows
    // the history of a shared finding is the school's, and its notes may name other classes
    res.json({ insight: i, history: i.shared ? [] : history })
  })

  app.post('/api/insights/:key/status', requireUser(), async (req, res) => {
    const i = await visibleInsight(req.user, req.params.key)
    if (i.shared) throw forbidden('This is a school-wide check, so your head teacher manages its follow-up.')
    const status = String(req.body?.status ?? '')
    if (!['OPEN', 'ACKNOWLEDGED', 'DISMISSED'].includes(status)) throw bad('status must be OPEN, ACKNOWLEDGED or DISMISSED.')
    const note = req.body?.note ? String(req.body.note).trim().slice(0, 500) : null
    if (status === 'DISMISSED' && !note) throw bad('Say why it can be set aside, so others know.')
    const actor = req.user.name ?? req.user.email ?? req.user.role
    await db.tx(async (t) => {
      if (status === 'OPEN') await t.query('DELETE FROM insight_status WHERE key = $1', [i.key])
      else
        await t.query(
          `INSERT INTO insight_status (key, school_id, status, severity_at, note, actor, at) VALUES ($1,$2,$3,$4,$5,$6, now())
           ON CONFLICT (key) DO UPDATE SET status = EXCLUDED.status, severity_at = EXCLUDED.severity_at, note = EXCLUDED.note, actor = EXCLUDED.actor, at = now()`,
          [i.key, i.schoolId, status, i.severity, note, actor],
        )
      await t.query('INSERT INTO insight_events (key, school_id, status, note, actor) VALUES ($1,$2,$3,$4,$5)', [i.key, i.schoolId, status, note, actor])
    })
    res.json({ insight: await visibleInsight(req.user, i.key) })
  })

  /**
   * The pulse: one sentence on how attendance is going and what needs doing, plus the few
   * numbers behind it with their recent weekly path. For a school (or a class teacher's class).
   */
  app.get('/api/insights-pulse', requireUser(), async (req, res) => {
    needOverview(req.user)
    const m = await liveModel(req)
    if (!m) throw noData()
    const classId = classScope(req.user, req.query.classId)
    const o = overviewView(m, { classId })
    const { all } = await scopedInsights(req.user, { schoolId: m.facts.school.id, classId })
    const active = all.filter((i) => i.status !== 'DISMISSED')
    const urgent = active.filter((i) => i.severity === 'HIGH' && i.status === 'OPEN')
    const weeks = new Map()
    for (const d of o.daily) {
      const w = weekStart(d.date)
      const x = weeks.get(w) ?? { week: w, marked: 0, attended: 0, registers: 0, expected: 0 }
      x.marked += d.marked
      x.attended += d.present + d.late
      x.registers += d.registers
      x.expected += d.expected
      weeks.set(w, x)
    }
    const weekly = [...weeks.values()].slice(-10).map((w) => ({ week: w.week, rate: w.marked ? (w.attended / w.marked) * 100 : null, registers: w.expected ? (w.registers / w.expected) * 100 : null }))
    const delta = o.recentRate !== null && o.priorRate !== null ? o.recentRate - o.priorRate : null
    const fmt = (x) => `${x.toFixed(1)}%`
    const who = classId ? (o.byClass[0]?.name ?? 'your class') : m.facts.school.name
    let headline = o.recentRate === null ? `No registers from ${who} in the last school days.` : `Attendance at ${who} is ${fmt(o.recentRate)} this week`
    if (o.recentRate !== null)
      headline += delta === null ? '.' : Math.abs(delta) < 1 ? ', steady on the 4 weeks before.' : `, ${delta < 0 ? 'down' : 'up'} ${Math.abs(delta).toFixed(1)} points on the 4 weeks before.`
    const shorts = urgent.slice(0, 3).map((i) => i.short)
    const next = urgent.length
      ? ` ${urgent.length} ${urgent.length === 1 ? 'thing needs' : 'things need'} action now: ${shorts.length <= 1 ? shorts[0] : `${shorts.slice(0, -1).join('; ')} and ${shorts.at(-1)}`}${urgent.length > 3 ? ', and more below' : ''}.`
      : active.some((i) => i.severity === 'HIGH')
        ? ' Everything urgent has been picked up.'
        : ' Nothing needs urgent action.'
    const mood = urgent.length ? 'concern' : active.some((i) => i.severity !== 'LOW' && i.status === 'OPEN') ? 'watch' : 'good'
    res.json({
      school: o.school,
      asOf: o.asOf,
      period: o.period,
      mood,
      headline: headline + next,
      kpis: [
        { id: 'week', label: 'Attendance this week', value: o.recentRate, unit: '%', delta, spark: weekly.map((w) => w.rate), good: 'up' },
        { id: 'term', label: o.period.term ? `${o.period.term.name.replace(/ \(test dates\)$/, '')} so far` : 'Last 14 weeks', value: o.termRate, unit: '%', delta: null, spark: null, good: 'up' },
        { id: 'flagged', label: 'Learners flagged', value: o.flagged, unit: '', delta: null, sub: `${o.highFlags} high priority`, spark: null, good: 'down' },
        { id: 'registers', label: 'Registers received this week', value: o.recentCompleteness * 100, unit: '%', delta: null, spark: weekly.map((w) => w.registers), good: 'up' },
      ],
      weeks: weekly.map((w) => w.week),
      counts: { urgent: urgent.length, active: active.length, dismissed: all.length - active.length },
    })
  })

  app.get('/api/analytics/series', requireUser(), async (req, res) => {
    needOverview(req.user)
    const level = String(req.query.level ?? 'school')
    if (!['network', 'school', 'class'].includes(level)) throw bad('level must be network, school or class.')
    const grain = String(req.query.grain ?? 'day')
    if (!['day', 'week'].includes(grain)) throw bad('grain must be day or week.')
    const split = String(req.query.split ?? 'none')
    if (!['none', 'gender', 'class', 'school', 'county'].includes(split)) throw bad('split must be none, gender, class, school or county.')

    let schoolId = null
    let classId = null
    if (level === 'network') {
      if (req.user.role !== 'SYSTEM_ADMIN') throw forbidden('Only system administrators can see all schools.')
    } else {
      schoolId = schoolScope(req.user, req.query.schoolId)
      if (!schoolId) throw bad('Say which school (schoolId).')
      if (level === 'class') {
        classId = classScope(req.user, req.query.classId)
        if (!classId) throw bad('Say which class (classId).')
      } else if (req.user.role === 'CLASS_TEACHER') throw forbidden('Class teachers can see their own class only.')
    }
    const to = date(req.query.to, 'to') ?? todayInNairobi()
    const from = date(req.query.from, 'from') ?? addDays(to, -98)
    if (from > to) throw bad('from must be on or before to.')

    const period = grain === 'week' ? `date_trunc('week', a.date)::date::text` : 'a.date::text'
    const segment = { none: `''`, gender: 'a.gender', class: 'a.class_id', school: 'a.school_id', county: 's.county' }[split]
    const { rows } = await db.query(
      `SELECT ${period} AS period, ${segment} AS segment,
              sum(a.marked)::int AS marked, sum(a.present)::int AS present, sum(a.late)::int AS late, sum(a.absent)::int AS absent,
              count(DISTINCT a.school_id || '/' || a.class_id || '/' || a.date)::int AS registers
         FROM att_daily a JOIN schools s ON s.school_id = a.school_id
        WHERE a.date BETWEEN $1 AND $2 AND ($3::text IS NULL OR a.school_id = $3) AND ($4::text IS NULL OR a.class_id = $4)
        GROUP BY 1, 2 ORDER BY 1, 2`,
      [from, to, schoolId, classId],
    )
    res.json({
      level,
      grain,
      split,
      from,
      to,
      points: rows.map((r) => ({ ...r, rate: r.marked ? ((r.present + r.late) / r.marked) * 100 : null })),
    })
  })

  app.get('/api/analytics/learners', requireUser(), async (req, res) => {
    // every learner, not only the flagged ones: beyond a counsellor's remit
    needArea(req.user, 'classes', 'learner lists')
    const schoolId = schoolScope(req.user, req.query.schoolId)
    if (!schoolId) throw bad('Say which school (schoolId).')
    const classId = classScope(req.user, req.query.classId)
    const severity = req.query.severity ? String(req.query.severity) : null
    if (severity && !['HIGH', 'WATCH', 'ANY'].includes(severity)) throw bad('severity must be HIGH, WATCH or ANY.')
    const { rows } = await db.query(
      `SELECT ls.student_id AS "studentId", l.name, l.admission_no AS "admissionNo", l.gender, ls.class_id AS "classId", c.name AS "className",
              ls.as_of::text AS "asOf", ls.days_marked AS "daysMarked", ls.rate_term AS "rateTerm", ls.rate_recent AS "rateRecent", ls.rate_prior AS "ratePrior",
              ls.window_absences AS "windowAbsences", ls.absent_streak AS "absentStreak", ls.last_present::text AS "lastPresent",
              ls.weekday_absence AS "weekdayAbsence", ls.severity, ls.reasons
         FROM learner_state ls JOIN learners l ON l.student_id = ls.student_id LEFT JOIN hub_classes c ON c.class_id = ls.class_id
        WHERE ls.school_id = $1 AND ($2::text IS NULL OR ls.class_id = $2)
          AND ($3::text IS NULL OR ($3 = 'ANY' AND ls.severity IS NOT NULL) OR ls.severity = $3)
        ORDER BY CASE ls.severity WHEN 'HIGH' THEN 0 WHEN 'WATCH' THEN 1 ELSE 2 END, ls.rate_term NULLS LAST, l.name`,
      [schoolId, classId, severity],
    )
    res.json({ learners: rows })
  })

  app.get('/api/analytics/status', requireUser(), async (req, res) => {
    needOverview(req.user)
    const schoolId = schoolScope(req.user, req.query.schoolId)
    const { rows } = await db.query(
      `SELECT scope, last_run_at AS "lastRunAt", as_of::text AS "asOf", insights, last_error AS "lastError" FROM analytics_runs
        WHERE ($1::text IS NULL OR scope = $1) ORDER BY scope`,
      [schoolId],
    )
    const dirty = await db.query(`SELECT count(*)::int AS n FROM att_dirty WHERE ($1::text IS NULL OR school_id = $1)`, [schoolId])
    res.json({ runs: rows, pendingDays: dirty.rows[0].n })
  })

  app.post('/api/analytics/run', requireUser(), async (req, res) => {
    if (!ADMINS.includes(req.user.role)) throw forbidden('Only administrators can start an analytics run.')
    const ids = req.user.role === 'SYSTEM_ADMIN' ? undefined : [req.user.schoolId]
    const out = await runAll(db, { schoolIds: ids })
    res.json(req.user.role === 'SYSTEM_ADMIN' ? out : { schools: out.schools.filter((s) => s.schoolId === req.user.schoolId) })
  })

  // ---------------------------------------------------------------- page views
  /** The school a page is about: system administrators name one, everyone else gets their own. */
  const pageSchool = (user, wanted) => {
    const id = schoolScope(user, wanted)
    if (!id) throw bad('Say which school (schoolId).')
    return id
  }
  const needArea = (user, area, what) => {
    if (!can(user.role, area)) throw forbidden(`Your role can't view ${what}.`)
  }
  const noData = () => new HttpError(404, 'No registers have synced for this school yet.')
  /** The school's model, or null if it has never synced a register (the dashboard then shows demo data). */
  async function liveModel(req) {
    const schoolId = pageSchool(req.user, req.query.schoolId)
    const m = await getModel(db, schoolId, { today: today() })
    if (!m) return null
    if (m.facts.daily.length) return m
    const ever = await db.query('SELECT 1 FROM att_daily WHERE school_id = $1 LIMIT 1', [schoolId])
    return ever.rows.length ? m : null
  }

  app.get('/api/analytics/availability', requireUser(), async (req, res) => {
    const m = await liveModel(req)
    res.json({ live: Boolean(m), asOf: m?.facts.asOf ?? null })
  })

  app.get('/api/analytics/overview', requireUser(), async (req, res) => {
    needArea(req.user, 'overview', 'the school overview')
    const m = await liveModel(req)
    if (!m) throw noData()
    res.json(overviewView(m, { classId: classScope(req.user, req.query.classId) }))
  })

  app.get('/api/analytics/flags', requireUser(), async (req, res) => {
    needArea(req.user, 'early-warning', 'the early-warning list')
    const m = await liveModel(req)
    if (!m) throw noData()
    // ?windowDays=..&windowAbsences=..&consecutive=..&termRateBelow=.. previews draft rules without saving them
    const draft = Object.keys(RULE_LIMITS).some((k) => req.query[k] !== undefined)
    if (draft && !can(req.user.role, 'rules')) throw forbidden('Only head teachers and administrators can try out absence rules.')
    const model = draft ? schoolModel({ ...m.facts, rules: sanitizeRules({ ...m.ctx.config.rules, ...req.query }) }) : m
    res.json(flagsView(model, { classId: classScope(req.user, req.query.classId) }))
  })

  app.get('/api/analytics/report', requireUser(), async (req, res) => {
    needArea(req.user, 'reports', 'term reports')
    const m = await liveModel(req)
    if (!m) throw noData()
    res.json(reportView(m, { classId: classScope(req.user, req.query.classId) }))
  })

  app.get('/api/analytics/capture', requireUser(), async (req, res) => {
    needArea(req.user, 'capture', 'capture and sync diagnostics')
    const m = await liveModel(req)
    if (!m) throw noData()
    const f = m.facts
    const view = await captureView(db, { schoolId: f.school.id, from: f.period.from, to: f.asOf })
    res.json({ ...view, asOf: f.asOf, period: f.period, school: { id: f.school.id, name: f.school.name }, calendarConfigured: f.calendarConfigured })
  })

  // ---------------------------------------------------------------- ask the registers
  app.get('/api/analytics/explore', requireUser(), async (req, res) => {
    needOverview(req.user)
    const classId = classScope(req.user, req.query.classId)
    const m = await liveModel(req)
    if (!m) throw noData()
    const own = req.user.role === 'CLASS_TEACHER'
    res.json({
      questions: questionsFor({ classOnly: own }),
      periods: PERIODS.map(({ value, label }) => ({ value, label })),
      classes: m.facts.classes.filter((c) => c.active > 0 && (!own || c.id === classId)).map((c) => ({ id: c.id, name: c.name })),
      ownClassOnly: own,
      defaults: { line: m.ctx.config.rules.termRateBelow },
    })
  })

  app.get('/api/analytics/explore/:question', requireUser(), async (req, res) => {
    needOverview(req.user)
    const classId = classScope(req.user, req.query.classId)
    const m = await liveModel(req)
    if (!m) throw noData()
    if (classId && !m.facts.classes.some((c) => c.id === classId)) throw new HttpError(404, 'Class not found in this school.')
    const out = answer(m, req.params.question, { classId, period: req.query.period, line: req.query.line, rate: req.query.rate })
    if (!out) throw new HttpError(404, 'That question is not available here.')
    res.json(out)
  })

  // ---------------------------------------------------------------- absence rules
  app.get('/api/rules', requireUser(), async (req, res) => {
    const schoolId = pageSchool(req.user, req.query.schoolId)
    const row = (await db.query('SELECT updated_by AS "updatedBy", updated_at AS "updatedAt" FROM school_rules WHERE school_id = $1', [schoolId])).rows[0]
    const rules = await loadRules(db, schoolId)
    res.json({ schoolId, rules: rules ?? DEFAULT_RULES, isDefault: !rules, updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null })
  })

  app.put('/api/rules', requireUser(), async (req, res) => {
    if (!can(req.user.role, 'rules')) throw forbidden('Only head teachers and administrators can change the absence rules.')
    const schoolId = pageSchool(req.user, req.body?.schoolId)
    const raw = req.body?.rules
    if (!raw || typeof raw !== 'object') throw bad('Send the rules to save.')
    for (const k of Object.keys(RULE_LIMITS)) if (!Number.isFinite(Number(raw[k]))) throw bad(`${k} must be a number.`)
    const rules = sanitizeRules(raw)
    const before = await loadRules(db, schoolId)
    const actor = req.user.name ?? req.user.email ?? req.user.role
    await db.tx(async (t) => {
      await t.query(
        `INSERT INTO school_rules (school_id, window_days, window_absences, consecutive, term_rate_below, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (school_id) DO UPDATE SET window_days = EXCLUDED.window_days, window_absences = EXCLUDED.window_absences,
           consecutive = EXCLUDED.consecutive, term_rate_below = EXCLUDED.term_rate_below, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [schoolId, rules.windowDays, rules.windowAbsences, rules.consecutive, rules.termRateBelow, actor],
      )
      await t.query('INSERT INTO rule_changes (school_id, actor, before, after) VALUES ($1,$2,$3,$4)', [schoolId, actor, before && JSON.stringify(before), JSON.stringify(rules)])
      // flags change with the rules: re-analyse this school on the next pass
      await t.query('DELETE FROM analytics_runs WHERE scope = $1', [schoolId])
    })
    markStale(schoolId)
    clearModelCache()
    res.json({ schoolId, rules, isDefault: false, updatedBy: actor })
  })

  app.get('/api/analytics/classes/:classId', requireUser(), async (req, res) => {
    needArea(req.user, 'classes', 'class registers')
    const classId = classScope(req.user, req.params.classId)
    const m = await liveModel(req)
    if (!m) throw noData()
    const weeks = Math.min(Math.max(Number(req.query.weeks) || 4, 1), 99)
    // class teachers see their class on its own, without the school-wide figures
    const v = classView(m, classId, { weeks, compareSchool: req.user.role !== 'CLASS_TEACHER' })
    if (!v) throw new HttpError(404, 'Class not found in this school.')
    res.json(v)
  })

  app.get('/api/analytics/learner/:studentId', requireUser(), async (req, res) => {
    const m = await liveModel(req)
    if (!m) throw noData()
    const l = m.learnerById.get(req.params.studentId)
    if (!l) throw new HttpError(404, 'Learner not found in this school.')
    if (req.user.role === 'CLASS_TEACHER' && l.classId !== req.user.classId) throw forbidden('This learner is not in your class.')
    const { rows } = await db.query(
      `SELECT date::text AS date, status, reason_code AS reason, to_char(captured_at AT TIME ZONE 'Africa/Nairobi', 'HH24:MI') AS time, capture_method AS method
         FROM attendance_records WHERE school_id = $1 AND student_id = $2 AND date BETWEEN $3 AND $4 ORDER BY date`,
      [m.facts.school.id, l.id, m.facts.period.from, m.facts.asOf],
    )
    res.json(learnerView(m, l.id, rows, { minimised: req.user.role === 'COUNSELLOR' }))
  })

  // ---------------------------------------------------------------- school calendar
  app.get('/api/calendar', requireUser(), async (req, res) => {
    const schoolId = schoolScope(req.user, req.query.schoolId)
    const { rows } = await db.query(
      `SELECT id::text, school_id AS "schoolId", kind, name, starts_on::text AS "startsOn", ends_on::text AS "endsOn"
         FROM school_calendar WHERE school_id IS NULL OR $1::text IS NULL OR school_id = $1 ORDER BY starts_on, id`,
      [schoolId],
    )
    res.json({ entries: rows })
  })

  /** National entries are for system administrators; a school administrator edits their own school's. */
  const calendarTarget = (user, schoolId) => {
    if (!ADMINS.includes(user.role)) throw forbidden('Only administrators can change the school calendar.')
    if (user.role === 'SCHOOL_ADMIN' && schoolId !== user.schoolId) throw forbidden("You can only change your own school's calendar.")
  }
  const invalidate = (schoolId) => {
    markStale(schoolId)
    clearModelCache()
    return schoolId ? db.query('DELETE FROM analytics_runs WHERE scope = $1', [schoolId]) : db.query('DELETE FROM analytics_runs')
  }

  app.post('/api/calendar', requireUser(), async (req, res) => {
    const b = req.body ?? {}
    const schoolId = b.schoolId ? String(b.schoolId) : null
    calendarTarget(req.user, schoolId)
    if (!['TERM', 'HOLIDAY', 'CLOSURE'].includes(b.kind)) throw bad('kind must be TERM, HOLIDAY or CLOSURE.')
    const name = String(b.name ?? '').trim()
    if (!name || name.length > 80) throw bad('Give it a name (up to 80 characters).')
    const startsOn = date(b.startsOn, 'startsOn')
    const endsOn = date(b.endsOn, 'endsOn')
    if (!startsOn || !endsOn) throw bad('startsOn and endsOn are required.')
    if (endsOn < startsOn) throw bad('endsOn must be on or after startsOn.')
    if (schoolId && !(await db.query('SELECT 1 FROM schools WHERE school_id = $1', [schoolId])).rows[0]) throw bad('Unknown school.')
    const { rows } = await db.query(
      `INSERT INTO school_calendar (school_id, kind, name, starts_on, ends_on) VALUES ($1,$2,$3,$4,$5)
       RETURNING id::text, school_id AS "schoolId", kind, name, starts_on::text AS "startsOn", ends_on::text AS "endsOn"`,
      [schoolId, b.kind, name, startsOn, endsOn],
    )
    await invalidate(schoolId)
    res.status(201).json({ entry: rows[0] })
  })

  app.delete('/api/calendar/:id', requireUser(), async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) throw bad('Unknown calendar entry.')
    const cur = (await db.query('SELECT school_id FROM school_calendar WHERE id = $1', [req.params.id])).rows[0]
    if (!cur) throw new HttpError(404, 'Calendar entry not found.')
    calendarTarget(req.user, cur.school_id)
    await db.query('DELETE FROM school_calendar WHERE id = $1', [req.params.id])
    await invalidate(cur.school_id)
    res.json({ ok: true })
  })
}
