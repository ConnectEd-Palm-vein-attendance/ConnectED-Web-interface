/*
 * Learner-level analysis. `learnerStates` computes each active learner's position (stored in
 * learner_state); the detectors summarise those states into cards per class and per school.
 * Flag severity comes from evaluate() in src/data/rules.ts, the same function the dashboard's
 * early-warning list uses, so the two can't disagree.
 */
import { evaluate, rate } from '../../../src/data/rules.ts'
import { WEEKDAY_NAME, weekday } from '../dates.mjs'
import { groupBy } from '../stats.mjs'
import { finding } from './context.mjs'

export function learnerStates(ctx) {
  const { f, config } = ctx
  const out = []
  const lastWeekStart = ctx.days.at(-5) ?? ctx.days[0]
  for (const l of ctx.activeLearners) {
    const hist = (f.marks.get(l.id) ?? []).filter((m) => m.date <= f.asOf)
    const flag = hist.length ? evaluate({ student_id: l.id }, { name: ctx.className(l.classId) }, hist, config.rules) : null

    let streak = 0
    for (let i = hist.length - 1; i >= 0 && hist[i].status === 'ABSENT'; i--) streak++
    const lastPresent = [...hist].reverse().find((m) => m.status !== 'ABSENT')?.date ?? null
    const lastMarked = hist.at(-1)?.date ?? null
    // school days since this learner was last marked on which their class DID take a register.
    // Never marked at all means newly enrolled, as far as the registers can tell: not counted.
    const unmarkedDays = lastMarked ? ctx.days.filter((d) => d > lastMarked && ctx.classesMarked(d).has(l.classId)).length : 0

    const wd = {}
    for (const m of hist) {
      const k = weekday(m.date)
      const s = (wd[k] ??= { marked: 0, absent: 0 })
      s.marked++
      if (m.status === 'ABSENT') s.absent++
    }
    const before = hist.filter((m) => m.date < lastWeekStart)

    out.push({
      studentId: l.id,
      classId: l.classId,
      name: l.name,
      gender: l.gender,
      daysMarked: hist.length,
      rateTerm: hist.length ? rate(hist) : null,
      rateBeforeLastWeek: before.length >= 10 ? rate(before) : null,
      rateRecent: hist.length >= 10 ? rate(hist.slice(-20)) : null,
      ratePrior: hist.length >= 30 ? rate(hist.slice(0, -20)) : null,
      windowAbsences: flag?.windowAbsences ?? hist.slice(-config.rules.windowDays).filter((m) => m.status === 'ABSENT').length,
      streak,
      unmarkedDays,
      lastPresent,
      weekdayAbsence: wd,
      severity: flag?.severity ?? null,
      reasons: flag?.reasons ?? [],
    })
  }
  return out
}

const brief = (s) => ({ studentId: s.studentId, name: s.name, classId: s.classId, streak: s.streak, unmarkedDays: s.unmarkedDays, lastPresent: s.lastPresent, rate: s.rateTerm })

/** Active learners absent, or simply not on the register, for many school days in a row. */
export function silentDropout(ctx, states) {
  const n = ctx.config.dropoutStreak
  const gone = states.filter((s) => s.streak >= n || s.unmarkedDays >= n)
  return [...groupBy(gone, (s) => s.classId)].map(([classId, list]) =>
    finding(ctx, {
      type: 'silent_dropout',
      classId,
      severity: 'HIGH',
      affected: list.length,
      magnitude: Math.max(...list.map((s) => Math.max(s.streak, s.unmarkedDays))) / n,
      confidence: 1,
      link: list.length === 1 ? `/learners/${list[0].studentId}` : '/early-warning',
      evidence: {
        school: ctx.schoolName,
        className: ctx.className(classId),
        threshold: n,
        learners: list.sort((a, b) => Math.max(b.streak, b.unmarkedDays) - Math.max(a.streak, a.unmarkedDays)).map(brief),
      },
    }),
  )
}

/** Learners below the term-rate line: a school summary, plus a card for each class with several. */
export function chronic(ctx, states) {
  const line = ctx.config.rules.termRateBelow
  const eligible = states.filter((s) => s.daysMarked >= 10)
  if (eligible.length === 0) return []
  const list = eligible.filter((s) => s.rateTerm < line)
  const newly = list.filter((s) => s.rateBeforeLastWeek !== null && s.rateBeforeLastWeek >= line)
  const byClass = [...groupBy(list, (s) => s.classId)]
    .map(([classId, l]) => ({ classId, name: ctx.className(classId), count: l.length, of: eligible.filter((s) => s.classId === classId).length }))
    .sort((a, b) => b.count - a.count)
  const share = list.length / eligible.length
  const out = []
  if (list.length > 0)
    out.push(
      finding(ctx, {
        type: 'chronic',
        severity: share >= 0.15 ? 'HIGH' : share >= 0.08 || newly.length >= 3 ? 'MEDIUM' : 'LOW',
        affected: list.length,
        magnitude: Math.max(share * 10, newly.length / 3),
        confidence: 1,
        classIds: byClass.map((x) => x.classId),
        link: '/early-warning',
        evidence: { school: ctx.schoolName, count: list.length, of: eligible.length, share, line, newly: newly.length, byClass: byClass.slice(0, 5) },
      }),
    )
  for (const c of byClass) {
    if (c.count < 3 && c.count / c.of < 0.2) continue
    out.push(
      finding(ctx, {
        type: 'chronic',
        classId: c.classId,
        severity: c.count / c.of >= 0.25 ? 'HIGH' : 'MEDIUM',
        affected: c.count,
        magnitude: (c.count / c.of) * 5,
        confidence: 1,
        link: `/classes/${c.classId}`,
        evidence: {
          school: ctx.schoolName,
          className: c.name,
          count: c.count,
          of: c.of,
          share: c.count / c.of,
          line,
          newly: newly.filter((s) => s.classId === c.classId).length,
          learners: list.filter((s) => s.classId === c.classId).sort((a, b) => a.rateTerm - b.rateTerm).slice(0, 10).map(brief),
        },
      }),
    )
  }
  return out
}

/** Learners who miss one particular weekday far more than any other: often work, markets or transport. */
export function weekdayPattern(ctx, states) {
  const hits = []
  for (const s of states) {
    for (const [wd, x] of Object.entries(s.weekdayAbsence)) {
      if (x.marked < 4 || x.absent < 3 || x.absent / x.marked < 0.5) continue
      let om = 0
      let oa = 0
      for (const [k, y] of Object.entries(s.weekdayAbsence))
        if (k !== wd) {
          om += y.marked
          oa += y.absent
        }
      if (om >= 8 && oa / om <= 0.15) hits.push({ wd: Number(wd), s, rate: x.absent / x.marked })
    }
  }
  return [...groupBy(hits, (h) => h.wd)].map(([wd, list]) =>
    finding(ctx, {
      type: 'weekday_pattern',
      keySuffix: String(wd),
      severity: list.length >= 5 ? 'MEDIUM' : 'LOW',
      affected: list.length,
      magnitude: list.length / 3,
      confidence: 1,
      classIds: list.map((h) => h.s.classId),
      link: '/early-warning',
      evidence: {
        school: ctx.schoolName,
        weekday: WEEKDAY_NAME[wd],
        learners: list.map((h) => ({ ...brief(h.s), missedShare: h.rate, className: ctx.className(h.s.classId) })),
      },
    }),
  )
}
