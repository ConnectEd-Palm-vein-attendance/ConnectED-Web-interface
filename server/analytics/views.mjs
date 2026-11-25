/*
 * Read models for the drill-down pages: school overview (also the class list), early-warning
 * list, one class's register, one learner. They are built from the same facts and learner
 * states as the insight cards, so a figure on a page and the card that mentions it can't
 * disagree. Everything here is pure apart from the cache in `getModel`.
 *
 * Every figure that depends on registers arriving carries how many did (`registers` against
 * `expected`, or a `completeness` share), so a page can say when a rate rests on partial data.
 */
import { buildContext, DEFAULT_CONFIG } from './detectors/context.mjs'
import { learnerStates } from './detectors/learners.mjs'
import { loadFacts } from './facts.mjs'
import { todayInNairobi, weekday, weekStart } from './dates.mjs'

const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']

function tally(rows) {
  const t = { marked: 0, present: 0, late: 0, absent: 0 }
  for (const r of rows) {
    t.marked += r.marked
    t.present += r.present
    t.late += r.late
    t.absent += r.absent
  }
  return { ...t, rate: t.marked ? ((t.present + t.late) / t.marked) * 100 : null }
}
const rateOfMarks = (marks) => (marks.length ? (marks.filter((m) => m.status !== 'ABSENT').length / marks.length) * 100 : null)

/** Facts plus learner states for one school: what every view is built from. */
export function schoolModel(facts, config = DEFAULT_CONFIG) {
  const ctx = buildContext(facts, config)
  const states = learnerStates(ctx)
  return { facts, ctx, states, stateById: new Map(states.map((s) => [s.studentId, s])), learnerById: new Map(facts.learners.map((l) => [l.id, l])) }
}

// ---------------------------------------------------------------- cache
const CACHE_MS = 60_000
const cache = new Map()
/** The school's model, rebuilt at most once a minute (or after an analytics run). Null when there is no data. */
export async function getModel(db, schoolId, { today = todayInNairobi() } = {}) {
  const run = (await db.query('SELECT last_run_at FROM analytics_runs WHERE scope = $1', [schoolId])).rows[0]
  const stamp = `${today}|${run ? new Date(run.last_run_at).toISOString() : ''}`
  const hit = cache.get(schoolId)
  if (hit && hit.stamp === stamp && Date.now() - hit.at < CACHE_MS) return hit.model
  const facts = await loadFacts(db, schoolId, { today })
  const model = facts ? schoolModel(facts) : null
  cache.set(schoolId, { stamp, at: Date.now(), model })
  return model
}
export const clearModelCache = () => cache.clear()

// ---------------------------------------------------------------- views
function header(m) {
  const f = m.facts
  return {
    source: 'live',
    school: { id: f.school.id, name: f.school.name, county: f.school.county },
    asOf: f.asOf,
    period: f.period,
    calendarConfigured: f.calendarConfigured,
    schoolDays: m.ctx.days.length,
    remainingSchoolDays: f.remainingSchoolDays.length,
    rules: m.ctx.config.rules,
  }
}

/** The classes a viewer looks at: one class for a class teacher, else every class with learners or registers. */
function scopeClasses(m, classId) {
  const f = m.facts
  const withData = new Set(f.daily.map((r) => r.classId))
  const all = f.classes.filter((c) => c.active > 0 || withData.has(c.id))
  return classId ? all.filter((c) => c.id === classId) : all
}

export function overviewView(m, { classId = null } = {}) {
  const { facts: f, ctx, states } = m
  const classes = scopeClasses(m, classId)
  const ids = new Set(classes.map((c) => c.id))
  const expectedIds = classes.filter((c) => c.active > 0).map((c) => c.id)
  const inScope = (r) => ids.has(r.classId)
  const days = ctx.days
  const line = ctx.config.rules.termRateBelow

  const daily = days.map((d) => {
    const marked = ctx.classesMarked(d)
    const registers = expectedIds.filter((c) => marked.has(c)).length
    // today's registers are still arriving: only those in count as expected so far
    return { date: d, ...tally(ctx.rowsIn([d], inScope)), registers, expected: d === f.today ? registers : expectedIds.length }
  })
  const lastDay = daily.at(-1) ?? { date: f.asOf, marked: 0, present: 0, late: 0, absent: 0, rate: null, registers: 0, expected: expectedIds.length }
  const recent = days.slice(-ctx.config.recentDays)
  const prior = days.slice(-(ctx.config.recentDays + ctx.config.baselineDays), -ctx.config.recentDays)

  const scoped = states.filter((s) => ids.has(s.classId))
  const isChronic = (s) => s.daysMarked >= 10 && s.rateTerm < line

  const byClass = classes.map((c) => {
    const cs = scoped.filter((s) => s.classId === c.id)
    return {
      classId: c.id,
      name: c.name,
      form: c.form,
      learners: c.active,
      rate: tally(ctx.rowsIn(days, (r) => r.classId === c.id)).rate,
      lastDayRate: tally(ctx.rowsIn([f.asOf], (r) => r.classId === c.id)).rate,
      recentRate: tally(ctx.rowsIn(recent, (r) => r.classId === c.id)).rate,
      flagged: cs.filter((s) => s.severity).length,
      high: cs.filter((s) => s.severity === 'HIGH').length,
      chronic: cs.filter(isChronic).length,
      completeness: c.active > 0 ? ctx.completeness(days, [c.id]) : null,
      recentCompleteness: c.active > 0 ? ctx.completeness(recent, [c.id]) : null,
    }
  })

  const weekdays = [1, 2, 3, 4, 5].map((wd) => {
    const t = tally(ctx.rowsIn(days.filter((d) => weekday(d) === wd), inScope))
    return { day: DAY[wd], absenceRate: t.rate === null ? null : 100 - t.rate, marked: t.marked }
  })
  const reasons = {}
  for (const r of f.reasons) if (ids.has(r.classId)) reasons[r.code] = (reasons[r.code] ?? 0) + r.n

  return {
    ...header(m),
    classId,
    learners: scoped.length,
    termRate: tally(ctx.rowsIn(days, inScope)).rate,
    recentRate: tally(ctx.rowsIn(recent, inScope)).rate,
    priorRate: prior.length ? tally(ctx.rowsIn(prior, inScope)).rate : null,
    lastDay,
    completeness: ctx.completeness(days, expectedIds),
    recentCompleteness: ctx.completeness(recent, expectedIds),
    flagged: scoped.filter((s) => s.severity).length,
    highFlags: scoped.filter((s) => s.severity === 'HIGH').length,
    chronic: scoped.filter(isChronic).length,
    daily,
    byClass,
    weekdays,
    reasons,
  }
}

/** Learners the absence rules flag, with their last 20 marks, worst first. */
export function flagsView(m, { classId = null } = {}) {
  const { facts: f, ctx } = m
  const flags = m.states
    .filter((s) => s.severity && (!classId || s.classId === classId))
    .map((s) => {
      const l = m.learnerById.get(s.studentId)
      return {
        studentId: s.studentId,
        name: s.name,
        admissionNo: l?.admissionNo ?? '',
        classId: s.classId,
        className: ctx.className(s.classId),
        severity: s.severity,
        reasons: s.reasons,
        termRate: s.rateTerm,
        windowAbsences: s.windowAbsences,
        streak: s.streak,
        unmarkedDays: s.unmarkedDays,
        lastAttended: s.lastPresent,
        trend: s.rateRecent !== null && s.ratePrior !== null ? s.rateRecent - s.ratePrior : null,
        recent: (f.marks.get(s.studentId) ?? []).filter((x) => x.date <= f.asOf).slice(-20),
      }
    })
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'HIGH' ? -1 : 1) || b.streak - a.streak || a.termRate - b.termRate)
  return { ...header(m), classId, flags }
}

export function classView(m, classId, { weeks = 4, compareSchool = true } = {}) {
  const { facts: f, ctx } = m
  const cls = f.classes.find((c) => c.id === classId)
  if (!cls) return null
  const all = ctx.days
  const days = weeks >= 99 ? all : all.slice(-weeks * 5)
  const daySet = new Set(days)
  const registerDays = all.filter((d) => ctx.classesMarked(d).has(classId))
  const rows = f.learners
    .filter((l) => l.classId === classId && l.status === 'ACTIVE')
    .map((l) => {
      const hist = (f.marks.get(l.id) ?? []).filter((x) => x.date <= f.asOf)
      const cells = {}
      for (const x of hist) if (daySet.has(x.date)) cells[x.date] = x.status
      const s = m.stateById.get(l.id)
      return {
        studentId: l.id,
        name: l.name,
        admissionNo: l.admissionNo ?? '',
        gender: l.gender,
        cells,
        termRate: rateOfMarks(hist),
        absences: hist.filter((x) => x.status === 'ABSENT').length,
        lates: hist.filter((x) => x.status === 'LATE').length,
        severity: s?.severity ?? null,
        reasons: s?.reasons ?? [],
      }
    })
  const weekly = [...new Set(all.map(weekStart))].map((w) => {
    const wd = all.filter((d) => weekStart(d) === w)
    return {
      week: w,
      classRate: tally(ctx.rowsIn(wd, (r) => r.classId === classId)).rate,
      schoolRate: compareSchool ? tally(ctx.rowsIn(wd)).rate : null,
      registers: wd.filter((d) => ctx.classesMarked(d).has(classId)).length,
      schoolDays: wd.length,
    }
  })
  return {
    ...header(m),
    cls: { id: cls.id, name: cls.name, form: cls.form, learners: cls.active },
    days,
    missingDays: days.filter((d) => d !== f.today && !ctx.classesMarked(d).has(classId)),
    registersThisTerm: registerDays.length,
    rows,
    weekly,
    compareSchool,
    termRate: tally(ctx.rowsIn(all, (r) => r.classId === classId)).rate,
  }
}

/**
 * One learner. `records` are their attendance rows for the period from the database (with the
 * reason and capture fields the facts don't carry). Counsellors get status history and flags
 * only: no capture method or device details.
 */
export function learnerView(m, studentId, records, { minimised = false } = {}) {
  const { facts: f, ctx } = m
  const l = m.learnerById.get(studentId)
  if (!l) return null
  const history = records
    .filter((r) => r.date >= f.period.from && r.date <= f.asOf)
    .map((r) => ({ date: r.date, status: r.status, reason: r.reason ?? null, time: r.time ?? null, method: minimised ? null : (r.method ?? null) }))
  const s = m.stateById.get(studentId) ?? null
  const methods = minimised ? null : {}
  if (methods) for (const h of history) if (h.status !== 'ABSENT' && h.method) methods[h.method] = (methods[h.method] ?? 0) + 1
  const classRegisterDays = ctx.days.filter((d) => ctx.classesMarked(d).has(l.classId))
  return {
    ...header(m),
    student: { id: l.id, name: l.name, admissionNo: l.admissionNo ?? '', gender: l.gender, status: l.status },
    cls: { id: l.classId, name: ctx.className(l.classId) },
    termDays: ctx.days,
    classRegisterDays,
    history,
    termRate: rateOfMarks(history),
    classRate: tally(ctx.rowsIn(ctx.days, (r) => r.classId === l.classId)).rate,
    absences: history.filter((h) => h.status === 'ABSENT').length,
    lates: history.filter((h) => h.status === 'LATE').length,
    state: s && {
      severity: s.severity,
      reasons: s.reasons,
      streak: s.streak,
      unmarkedDays: s.unmarkedDays,
      lastPresent: s.lastPresent,
      rateRecent: s.rateRecent,
      ratePrior: s.ratePrior,
      windowAbsences: s.windowAbsences,
      weekdayAbsence: s.weekdayAbsence,
    },
    methods,
    minimised,
  }
}

/** Term report: one row per class and per learner, with the totals a board report needs. */
export function reportView(m, { classId = null } = {}) {
  const { facts: f, ctx } = m
  const line = ctx.config.rules.termRateBelow
  const classes = scopeClasses(m, classId)
  const learnerRows = []
  const classRows = classes.map((c) => {
    let present = 0
    let late = 0
    let absent = 0
    let chronic = 0
    let flagged = 0
    for (const l of f.learners) {
      if (l.classId !== c.id || l.status !== 'ACTIVE') continue
      const hist = (f.marks.get(l.id) ?? []).filter((x) => x.date <= f.asOf)
      const p = hist.filter((x) => x.status === 'PRESENT').length
      const lt = hist.filter((x) => x.status === 'LATE').length
      const a = hist.length - p - lt
      const rate = rateOfMarks(hist)
      const s = m.stateById.get(l.id)
      present += p
      late += lt
      absent += a
      if (hist.length >= 10 && rate < line) chronic++
      if (s?.severity) flagged++
      learnerRows.push({ studentId: l.id, name: l.name, admissionNo: l.admissionNo ?? '', className: c.name, days: hist.length, present: p, late: lt, absent: a, rate, severity: s?.severity ?? null })
    }
    const days = present + late + absent
    return {
      classId: c.id,
      name: c.name,
      learners: c.active,
      learnerDays: days,
      present,
      late,
      absent,
      rate: days ? ((present + late) / days) * 100 : null,
      chronic,
      flagged,
      completeness: c.active > 0 ? ctx.completeness(ctx.days, [c.id]) : null,
    }
  })
  return { ...header(m), classId, classRows, learnerRows, completeness: ctx.completeness(ctx.days, classes.filter((c) => c.active > 0).map((c) => c.id)) }
}
