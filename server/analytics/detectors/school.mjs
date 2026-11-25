/*
 * School- and class-level movement: what changed this week and why, sustained declines,
 * an unusual single day, weekday effects, classes far behind the rest, and where the term is
 * heading. Each returns findings; none reads the database.
 */
import { WEEKDAY_NAME, weekday, weekStart } from '../dates.mjs'
import { attribute, clamp, groupBy, mad, median, std, sum } from '../stats.mjs'
import { finding, genderLabel } from './context.mjs'

/** Last 5 school days against the 20 before, school-wide and per class, with the reasons. */
export function weekChange(ctx) {
  const { days, config: c } = ctx
  if (days.length < c.recentDays + 10) return []
  const recent = days.slice(-c.recentDays)
  const base = days.slice(-(c.recentDays + c.baselineDays), -c.recentDays)
  const R = ctx.rowsIn(recent)
  const B = ctx.rowsIn(base)
  const sr = sum(R)
  const sb = sum(B)
  const out = []
  const period = { start: recent[0], end: recent.at(-1) }

  if (sr.marked && sb.marked) {
    const delta = sr.rate - sb.rate
    if (Math.abs(delta) >= c.schoolChangePts) {
      const down = delta < 0
      const pick = (rows) =>
        (down ? rows : [...rows].reverse()).filter((x) => (down ? x.contribution < 0 : x.contribution > 0)).slice(0, 3)
      const byClass = pick(attribute(B, R, (r) => r.classId)).map((x) => ({ ...x, name: ctx.className(x.key) }))
      const byGender = pick(attribute(B, R, (r) => r.gender)).map((x) => ({ ...x, name: genderLabel(x.key) }))
      out.push(
        finding(ctx, {
          type: 'week_change',
          severity: delta <= -8 ? 'HIGH' : down ? 'MEDIUM' : 'LOW',
          affected: ctx.activeLearners.length,
          magnitude: Math.abs(delta) / c.schoolChangePts,
          confidence: ctx.completeness(recent),
          period,
          classIds: byClass.map((x) => x.key),
          link: '/overview',
          evidence: {
            school: ctx.schoolName,
            rate: sr.rate,
            baseline: sb.rate,
            delta,
            baseFrom: base[0],
            baseTo: base.at(-1),
            byClass,
            byGender,
            completeness: ctx.completeness(recent),
          },
        }),
      )
    }
  }

  for (const cls of ctx.expected) {
    const r = sum(R.filter((x) => x.classId === cls.id))
    const b = sum(B.filter((x) => x.classId === cls.id))
    if (r.marked < c.minClassMarked || b.marked < c.minClassMarked) continue
    const delta = r.rate - b.rate
    if (delta > -c.classDropPts) continue
    const byGender = attribute(
      B.filter((x) => x.classId === cls.id),
      R.filter((x) => x.classId === cls.id),
      (x) => x.gender,
    )
      .filter((x) => x.contribution < 0)
      .slice(0, 2)
      .map((x) => ({ ...x, name: genderLabel(x.key) }))
    out.push(
      finding(ctx, {
        type: 'week_change',
        classId: cls.id,
        severity: delta <= -15 ? 'HIGH' : 'MEDIUM',
        affected: cls.active,
        magnitude: Math.abs(delta) / c.classDropPts,
        confidence: ctx.completeness(recent, [cls.id]),
        period,
        link: `/classes/${cls.id}`,
        evidence: { school: ctx.schoolName, className: cls.name, rate: r.rate, baseline: b.rate, delta, byGender },
      }),
    )
  }
  return out
}

/** Weekly rates (weeks with at least 3 school days) for the school or one class. */
function weeklyRates(ctx, classId) {
  const weeks = groupBy(ctx.days, weekStart)
  const out = []
  for (const [start, ds] of weeks) {
    if (ds.length < 3) continue
    const s = sum(ds.map((d) => ctx.dayTotal(d, classId)).map((t) => ({ marked: t.marked, present: t.attended, late: 0 })))
    if (s.marked) out.push({ week: start, rate: s.rate, marked: s.marked })
  }
  return out
}

/** Least-squares line through weekly rates: slope (points/week) and how well it fits (R²). */
function fit(ys) {
  const n = ys.length
  const mx = (n - 1) / 2
  const my = ys.reduce((a, y) => a + y, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  ys.forEach((y, x) => {
    sxy += (x - mx) * (y - my)
    sxx += (x - mx) ** 2
    syy += (y - my) ** 2
  })
  const slope = sxy / sxx
  return { slope, r2: syy ? (sxy * sxy) / (sxx * syy) : 0 }
}

/**
 * A sustained decline over the last 4–6 weeks. Weekly rates are noisy (a class of 30 moves
 * ±3 points by chance), so this fits a line rather than demanding every week be lower: it
 * needs a clearly negative slope that explains most of the movement, and a real total fall.
 */
export function trend(ctx) {
  const out = []
  const scan = (classId) => {
    const w = weeklyRates(ctx, classId)
    if (classId && w.slice(-6).some((x) => x.marked < ctx.config.minClassMarked)) return
    const need = classId ? 6 : 3
    let run = null
    for (const k of [6, 5, 4]) {
      if (w.length < k) continue
      const tail = w.slice(-k)
      const { slope, r2 } = fit(tail.map((x) => x.rate))
      // ...and it must already have been falling before the last two weeks, or it's a sudden
      // drop (week_change's job) that happens to straddle a weekend, not a trend
      const priorFall = tail[0].rate - tail.at(-3).rate
      if (slope < 0 && r2 >= 0.6 && -slope * (k - 1) >= need && priorFall >= need / 2) {
        run = { tail, slope, drop: -slope * (k - 1) }
        break
      }
    }
    if (!run) return
    const { drop, slope, tail } = run
    const cls = classId ? ctx.classById.get(classId) : null
    out.push(
      finding(ctx, {
        type: 'trend',
        classId: classId ?? undefined,
        severity: drop >= 2 * need ? 'HIGH' : 'MEDIUM',
        affected: cls ? cls.active : ctx.activeLearners.length,
        magnitude: drop / need,
        confidence: ctx.completeness(ctx.days.filter((d) => d >= tail[0].week), classId ? [classId] : undefined),
        period: { start: tail[0].week, end: ctx.f.asOf },
        link: classId ? `/classes/${classId}` : '/overview',
        evidence: { school: ctx.schoolName, className: cls?.name ?? null, weeks: tail, drop, perWeek: -slope },
      }),
    )
  }
  scan(null)
  for (const c of ctx.expected) scan(c.id)
  return out
}

/** The latest school day against the usual rate for that weekday. */
export function dayAnomaly(ctx) {
  const recentDays = ctx.days.slice(-3).reverse()
  const d = recentDays.find((x) => ctx.dayTotal(x).marked > 0)
  if (!d) return []
  const today = ctx.dayTotal(d)
  const prior = ctx.days.filter((x) => x < d)
  let pool = prior.filter((x) => weekday(x) === weekday(d))
  let usualLabel = `${WEEKDAY_NAME[weekday(d)]}s`
  let rates = pool.map((x) => ctx.dayTotal(x)).filter((t) => t.marked > 0).map((t) => t.rate)
  if (rates.length < 3) {
    rates = prior.map((x) => ctx.dayTotal(x)).filter((t) => t.marked > 0).map((t) => t.rate)
    usualLabel = 'school days'
    if (rates.length < 8) return []
  }
  const usual = median(rates)
  const drop = usual - today.rate
  const spread = Math.max(std(rates) || 0, 1.5)
  if (drop < 5 || drop / spread < 2) return []

  // reasons arrive per class; total them by code for the day
  const byCode = new Map()
  for (const r of ctx.f.reasons) if (r.date === d) byCode.set(r.code, (byCode.get(r.code) ?? 0) + r.n)
  const totalAbs = [...byCode.values()].reduce((a, n) => a + n, 0)
  const topReason = [...byCode].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n)[0]
  const byClass = ctx.expected
    .map((c) => ({ key: c.id, name: c.name, rate: ctx.dayTotal(d, c.id).rate }))
    .filter((x) => Number.isFinite(x.rate))
    .sort((a, b) => a.rate - b.rate)
    .slice(0, 3)
  return [
    finding(ctx, {
      type: 'day_anomaly',
      keySuffix: d,
      severity: drop >= 15 ? 'HIGH' : 'MEDIUM',
      affected: today.marked - today.attended,
      magnitude: drop / 5,
      confidence: ctx.completeness([d]),
      period: { start: d, end: d },
      classIds: byClass.map((x) => x.key),
      link: '/overview',
      evidence: {
        school: ctx.schoolName,
        date: d,
        rate: today.rate,
        usual,
        usualLabel,
        absent: today.marked - today.attended,
        topReason: topReason && totalAbs ? { code: topReason.code, share: topReason.n / totalAbs } : null,
        lowestClasses: byClass,
      },
    }),
  ]
}

/** One weekday markedly worse than the others, over the whole period. */
export function weekdayEffect(ctx) {
  const by = groupBy(ctx.days, weekday)
  const rows = []
  for (const [wd, ds] of by) {
    if (ds.length < 3) continue
    const s = sum(ds.map((d) => ctx.dayTotal(d)).map((t) => ({ marked: t.marked, present: t.attended, late: 0 })))
    if (s.marked) rows.push({ wd, absence: 100 - s.rate })
  }
  if (rows.length < 4) return []
  rows.sort((a, b) => b.absence - a.absence)
  const [worst, ...rest] = rows
  const others = rest.reduce((a, r) => a + r.absence, 0) / rest.length
  if (worst.absence - others < 3 || worst.absence < others * 1.4) return []
  return [
    finding(ctx, {
      type: 'weekday_effect',
      keySuffix: String(worst.wd),
      severity: 'LOW',
      affected: ctx.activeLearners.length,
      magnitude: (worst.absence - others) / 3,
      confidence: ctx.completeness(ctx.days),
      link: '/overview',
      evidence: { school: ctx.schoolName, weekday: WEEKDAY_NAME[worst.wd], absence: worst.absence, others },
    }),
  ]
}

/** Classes well below the school's typical class over the period. */
export function classOutlier(ctx) {
  const rates = ctx.expected
    .map((c) => {
      const s = sum(ctx.rowsIn(ctx.days, (r) => r.classId === c.id))
      return { c, ...s }
    })
    .filter((x) => x.marked >= 100)
  if (rates.length < 4) return []
  const m = median(rates.map((x) => x.rate))
  const cut = m - Math.max(5, 3 * 1.4826 * mad(rates.map((x) => x.rate)))
  return rates
    .filter((x) => x.rate < cut)
    .map((x) =>
      finding(ctx, {
        type: 'class_outlier',
        classId: x.c.id,
        severity: 'MEDIUM',
        affected: x.c.active,
        magnitude: (m - x.rate) / 5,
        confidence: ctx.completeness(ctx.days, [x.c.id]),
        link: `/classes/${x.c.id}`,
        evidence: { school: ctx.schoolName, className: x.c.name, rate: x.rate, median: m },
      }),
    )
}

/**
 * Where the term ends if the rest of it runs at `assumeRate` (default: the last two weeks'
 * rate), and what it would take to hit the target. Null when there is nothing to project.
 */
export function termOutlook(ctx, { classId = null, assumeRate = null } = {}) {
  const remaining = ctx.f.remainingSchoolDays.length
  if (!ctx.f.period.term || remaining === 0 || ctx.days.length < 10) return null
  const inScope = classId ? (r) => r.classId === classId : undefined
  const all = sum(ctx.rowsIn(ctx.days, inScope))
  const lastDays = ctx.days.slice(-10).filter((d) => ctx.dayTotal(d, classId).marked > 0)
  const recent = sum(ctx.rowsIn(lastDays, inScope))
  if (!all.marked || !recent.marked) return null
  const futureMarked = remaining * (recent.marked / lastDays.length)
  const target = ctx.config.target
  return {
    term: ctx.f.period.term.name,
    termEnd: ctx.f.period.term.end,
    rateSoFar: all.rate,
    recentRate: recent.rate,
    projected: ((all.attended + ((assumeRate ?? recent.rate) / 100) * futureMarked) / (all.marked + futureMarked)) * 100,
    target,
    required: (((target / 100) * (all.marked + futureMarked) - all.attended) / futureMarked) * 100,
    remainingDays: remaining,
    lastDays,
  }
}

/** A card when the term is on course to end below target. */
export function projection(ctx) {
  const o = termOutlook(ctx)
  if (!o || o.projected >= o.target) return []
  const { lastDays, ...evidence } = o
  return [
    finding(ctx, {
      type: 'projection',
      severity: 'MEDIUM',
      affected: ctx.activeLearners.length,
      magnitude: clamp((o.target - o.projected) / 3, 0.5, 3),
      confidence: ctx.completeness(lastDays),
      link: '/reports',
      evidence: { school: ctx.schoolName, ...evidence },
    }),
  ]
}
