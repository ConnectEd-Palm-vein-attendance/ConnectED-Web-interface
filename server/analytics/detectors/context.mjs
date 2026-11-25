/*
 * What every school detector gets: the loaded facts plus cached lookups over them, and the
 * thresholds in force. A finding is a plain object; rank.mjs scores it and narrate.mjs words it.
 */
import { DEFAULT_RULES } from '../../../src/data/rules.ts'
import { groupBy, sum } from '../stats.mjs'

export const DEFAULT_CONFIG = {
  rules: DEFAULT_RULES, // the same early-warning thresholds the dashboard uses
  recentDays: 5, // "this week": the last 5 school days
  baselineDays: 20, // compared with the 4 weeks before
  schoolChangePts: 3, // a school-wide move this large is worth a card
  classDropPts: 8, // a single class is noisier, so it must move further
  minClassMarked: 40, // learner-days needed before a class's rate is trusted
  dropoutStreak: 10, // school days absent (or unmarked) in a row
  target: 90, // term attendance target, %
}

export function buildContext(facts, baseConfig = DEFAULT_CONFIG) {
  const f = facts
  // the school's own absence rules, when it has set them
  const config = f.rules ? { ...baseConfig, rules: f.rules } : baseConfig
  const classById = new Map(f.classes.map((c) => [c.id, c]))
  const expected = f.classes.filter((c) => c.active > 0)
  const days = f.schoolDays.filter((d) => d <= f.asOf)
  const byDate = groupBy(f.daily, (r) => r.date)
  const totals = new Map()

  /** Totals for one day, optionally one class. Memoised: detectors ask repeatedly. */
  const dayTotal = (date, classId) => {
    const k = `${date}|${classId ?? ''}`
    let t = totals.get(k)
    if (!t) totals.set(k, (t = sum((byDate.get(date) ?? []).filter((r) => !classId || r.classId === classId))))
    return t
  }
  const rowsIn = (dates, pred) => dates.flatMap((d) => (byDate.get(d) ?? []).filter((r) => !pred || pred(r)))
  const classesMarked = (date) => new Set((byDate.get(date) ?? []).map((r) => r.classId))

  /** Share of expected class registers that arrived over `dates` (1 when nothing was expected). */
  function completeness(dates, classIds = expected.map((c) => c.id)) {
    if (!dates.length || !classIds.length) return 1
    let have = 0
    let due = 0
    for (const d of dates) {
      const s = classesMarked(d)
      for (const c of classIds) {
        if (s.has(c)) have++
        if (s.has(c) || d !== f.today) due++ // today's are not late yet
      }
    }
    return due ? have / due : 1
  }

  return {
    f,
    config,
    schoolId: f.school.id,
    schoolName: f.school.name,
    classById,
    expected,
    days,
    dayTotal,
    rowsIn,
    classesMarked,
    completeness,
    className: (id) => classById.get(id)?.name ?? id,
    activeLearners: f.learners.filter((l) => l.status === 'ACTIVE'),
  }
}

/** Builds a finding with the fields every consumer relies on. */
export function finding(ctx, o) {
  const scopeId = o.studentId ?? o.classId ?? ctx.schoolId
  const { keySuffix, ...rest } = o
  return {
    severity: 'MEDIUM',
    affected: 0,
    magnitude: 1,
    confidence: 1,
    period: { start: ctx.f.period.from, end: ctx.f.asOf },
    link: null,
    ...rest,
    key: `${o.type}:${ctx.schoolId}:${scopeId}${keySuffix ? `:${keySuffix}` : ''}`,
    schoolId: ctx.schoolId,
    classId: o.classId ?? null,
    studentId: o.studentId ?? null,
    classIds: [...new Set([...(o.classIds ?? []), ...(o.classId ? [o.classId] : [])])],
  }
}

export const genderLabel = (g) => {
  const x = String(g ?? '').trim().toUpperCase()
  if (x.startsWith('F')) return 'girls'
  if (x.startsWith('M')) return 'boys'
  return 'learners with no gender recorded'
}
