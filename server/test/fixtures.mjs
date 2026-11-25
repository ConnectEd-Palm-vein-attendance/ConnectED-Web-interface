/*
 * A synthetic school with known patterns planted in it, so each detector can be checked for
 * catching what it should and staying quiet on clean data. Deterministic (seeded PRNG).
 */
import { addDays, isWeekday, weekday } from '../analytics/dates.mjs'

export function prng(seed = 42) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const TERM = { name: 'Term 3 2026', start: '2026-08-31', end: '2026-11-27' }
export const TODAY = '2026-11-12' // a Thursday, 11 weeks in

export const schoolDaysOf = (from, to) => {
  const out = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWeekday(d)) out.push(d)
  return out
}

/**
 * plants: a set of names from
 *   dropout        learner F1-00 absent for the last 12 school days
 *   monday         learner F1-01 absent every Monday
 *   classCrash     Form 3 at ~65% over the last 5 school days
 *   perfect        Form 4 marked 100% present for the last 12 days
 *   missing        Form 5 sent no register for the 3 school days before today
 *   decline        Form 6 falling week by week for the last 5 weeks
 *   chronic        six Form 2 learners at ~80% all term
 */
export function makeSchool({ plants = [], seed = 7, today = TODAY, base = 0.95 } = {}) {
  const P = new Set(plants)
  const rnd = prng(seed)
  const school = { id: 'SCH-T1', name: 'Test Secondary', county: 'Machakos' }
  const classes = [1, 2, 3, 4, 5, 6].map((f) => ({ id: `T-F${f}`, name: `Form ${f}`, form: f, active: 30 }))
  const learners = []
  for (const c of classes)
    for (let i = 0; i < 30; i++)
      learners.push({ id: `${c.id}-${String(i).padStart(2, '0')}`, classId: c.id, name: `Learner ${c.form}-${i}`, gender: i % 2 ? 'M' : 'F', status: 'ACTIVE' })

  const days = schoolDaysOf(TERM.start, today)
  const last = (n) => new Set(days.slice(-n))
  const crash = last(5)
  const perfect = last(12)
  const dropout = last(12)
  const missing = new Set(days.filter((d) => d < today).slice(-3))
  const weekIdx = (d) => Math.floor(days.indexOf(d) / 5)
  const totalWeeks = weekIdx(days.at(-1))

  const marks = new Map()
  for (const l of learners) {
    const hist = []
    for (const d of days) {
      if (P.has('missing') && l.classId === 'T-F5' && missing.has(d)) continue
      let p = base
      if (P.has('classCrash') && l.classId === 'T-F3' && crash.has(d)) p = 0.65
      if (P.has('decline') && l.classId === 'T-F6') {
        const back = totalWeeks - weekIdx(d) // 0 = this week
        if (back <= 4) p = 0.97 - (4 - back) * 0.06
      }
      if (P.has('chronic') && l.classId === 'T-F2' && Number(l.id.slice(-2)) < 6) p = 0.8
      let status = rnd() < p ? (rnd() < 0.05 ? 'LATE' : 'PRESENT') : 'ABSENT'
      if (P.has('perfect') && l.classId === 'T-F4' && perfect.has(d)) status = 'PRESENT'
      if (P.has('dropout') && l.id === 'T-F1-00' && dropout.has(d)) status = 'ABSENT'
      if (P.has('monday') && l.id === 'T-F1-01') status = weekday(d) === 1 ? 'ABSENT' : 'PRESENT'
      hist.push({ date: d, status })
    }
    marks.set(l.id, hist)
  }

  // the same aggregation the rollup does in SQL
  const agg = new Map()
  for (const l of learners)
    for (const m of marks.get(l.id)) {
      const k = `${l.classId}|${m.date}|${l.gender}`
      const r = agg.get(k) ?? { classId: l.classId, date: m.date, gender: l.gender, marked: 0, present: 0, late: 0, absent: 0 }
      r.marked++
      r[m.status.toLowerCase()]++
      agg.set(k, r)
    }

  return {
    school,
    today,
    asOf: days.at(-1),
    period: { from: TERM.start, to: days.at(-1), term: TERM },
    calendarConfigured: true,
    schoolDays: days,
    remainingSchoolDays: schoolDaysOf(addDays(today, 1), TERM.end),
    classes,
    learners,
    daily: [...agg.values()].sort((a, b) => a.date.localeCompare(b.date)),
    marks,
    reasons: [],
    devices: [],
    batches: [],
  }
}
