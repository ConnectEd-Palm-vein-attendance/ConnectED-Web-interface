/*
 * "Ask the registers": a fixed set of questions a person can put to their school's data, with
 * settings they can change. Each answer is computed from the same model as the pages and the
 * insight cards, worded from templates, and says how it was reached. No language model and no
 * outside service. Pure.
 *
 *   headline  one or two sentences answering the question
 *   how       how it was worked out
 *   visual    a chart in the shape InsightChart draws, or null
 *   table     { columns, rows: [{ cells, link }] } or null
 */
import { fmtDay, weekday, weekStart, WEEKDAY_NAME } from './dates.mjs'
import { termOutlook } from './detectors/school.mjs'
import { clamp, groupBy, sum } from './stats.mjs'

const pct = (x) => (x === null || !Number.isFinite(x) ? '–' : `${x.toFixed(1)}%`)
const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const REASON = { ILLNESS: 'Illness', FAMILY: 'Family reasons', WEATHER: 'Weather', UNKNOWN: 'No reason given' }

export const PERIODS = [
  { value: 'week', label: 'Last 5 school days', days: 5 },
  { value: 'month', label: 'Last 20 school days', days: 20 },
  { value: 'term', label: 'Whole term', days: null },
]

/** `params` names the settings a question takes; `wholeSchool` questions are not for one class. */
export const QUESTIONS = [
  { id: 'follow_up', label: 'Who should we follow up first?', params: [] },
  { id: 'below', label: 'Who is below an attendance level?', params: ['period', 'line'] },
  { id: 'change', label: 'Is attendance getting better or worse?', params: [] },
  { id: 'classes', label: 'How do the classes compare?', params: ['period'], wholeSchool: true },
  { id: 'weekdays', label: 'Which day is missed most?', params: ['period'] },
  { id: 'reasons', label: 'Why are learners absent?', params: ['period'] },
  { id: 'registers', label: 'Which registers are missing?', params: ['period'] },
  { id: 'whatif', label: 'Where will the term end if…?', params: ['rate'] },
]

export const questionsFor = ({ classOnly }) => QUESTIONS.filter((q) => !(classOnly && q.wholeSchool))

const number = (v, fallback, lo, hi) => {
  const x = v === undefined || v === '' ? NaN : Number(v)
  return Number.isFinite(x) ? Math.round(clamp(x, lo, hi)) : fallback
}

/** The slice of the model a question looks at: the classes in scope and the chosen school days. */
function slice(m, classId, params) {
  const { ctx } = m
  const period = PERIODS.find((p) => p.value === params.period) ?? PERIODS.at(-1)
  const days = period.days ? ctx.days.slice(-period.days) : ctx.days
  const classes = ctx.f.classes.filter((c) => (classId ? c.id === classId : c.active > 0))
  const ids = new Set(classes.map((c) => c.id))
  const inScope = (r) => ids.has(r.classId)
  const learners = ctx.activeLearners.filter((l) => ids.has(l.classId))
  const who = classId ? ctx.className(classId) : ctx.schoolName
  const span = period.days ? `in the last ${n(days.length, 'school day')}` : 'over the whole term'
  return { m, ctx, period, days, classes, ids, inScope, learners, who, span, classId }
}

const learnerLink = (id) => `/learners/${encodeURIComponent(id)}`
const marksOf = (s, id, days) => {
  const set = new Set(days)
  return (s.ctx.f.marks.get(id) ?? []).filter((x) => set.has(x.date))
}

const ANSWER = {
  follow_up(s) {
    const flagged = s.m.states
      .filter((x) => x.severity && s.ids.has(x.classId))
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'HIGH' ? -1 : 1) || b.streak - a.streak || a.rateTerm - b.rateTerm)
    const high = flagged.filter((x) => x.severity === 'HIGH').length
    const first = flagged[0]
    return {
      headline: first
        ? `${n(flagged.length, 'learner')} in ${s.who} ${flagged.length === 1 ? 'is' : 'are'} flagged, ${high} high priority. Start with ${first.name} (${s.ctx.className(first.classId)}): ${first.reasons.join('; ')}.`
        : `No learner in ${s.who} is flagged by the absence rules.`,
      how: 'The school’s absence rules, high priority first, then the longest current run of absences, then the lowest term attendance.',
      visual: null,
      table: first ? {
        columns: ['Learner', 'Class', 'Priority', 'Term attendance', 'Why flagged'],
        rows: flagged.map((x) => ({
          cells: [x.name, s.ctx.className(x.classId), x.severity === 'HIGH' ? 'High' : 'Watch', pct(x.rateTerm), x.reasons.join('; ')],
          link: learnerLink(x.studentId),
        })),
      } : null,
    }
  },

  below(s, p) {
    const line = number(p.line, s.ctx.config.rules.termRateBelow, 50, 99)
    const need = Math.max(1, Math.min(10, Math.ceil(s.days.length * 0.6)))
    const rated = s.learners
      .map((l) => {
        const marks = marksOf(s, l.id, s.days)
        const absent = marks.filter((x) => x.status === 'ABSENT').length
        return { l, marks, absent, rate: marks.length ? ((marks.length - absent) / marks.length) * 100 : null }
      })
      .filter((x) => x.marks.length >= need)
    const under = rated.filter((x) => x.rate < line).sort((a, b) => a.rate - b.rate)
    return {
      headline: rated.length
        ? `${under.length} of ${n(rated.length, 'learner')} in ${s.who} attended less than ${line}% ${s.span}.`
        : `No learner in ${s.who} has ${need} or more days marked ${s.span}.`,
      how: `Present or late, divided by days marked, ${s.span}. Learners with fewer than ${n(need, 'day')} marked are left out.`,
      settings: { line },
      visual: null,
      table: under.length
        ? {
            columns: ['Learner', 'Class', 'Attendance', 'Days absent', 'Days marked'],
            rows: under.map((x) => ({ cells: [x.l.name, s.ctx.className(x.l.classId), pct(x.rate), x.absent, x.marks.length], link: learnerLink(x.l.id) })),
          }
        : null,
    }
  },

  change(s) {
    const { ctx } = s
    const rate = (days) => (days.length ? sum(ctx.rowsIn(days, s.inScope)).rate : NaN)
    const recent = rate(ctx.days.slice(-ctx.config.recentDays))
    const before = rate(ctx.days.slice(-(ctx.config.recentDays + ctx.config.baselineDays), -ctx.config.recentDays))
    const weeks = [...groupBy(ctx.days, weekStart)].map(([week, ds]) => ({ week, rate: rate(ds), days: ds.length })).filter((w) => Number.isFinite(w.rate))
    const delta = recent - before
    const verdict = !Number.isFinite(delta)
      ? `There is not enough history yet to compare for ${s.who}.`
      : Math.abs(delta) < 1
        ? `Attendance in ${s.who} is steady: ${pct(recent)} in the last ${ctx.config.recentDays} school days, ${pct(before)} before.`
        : `Attendance in ${s.who} is ${delta > 0 ? 'better' : 'worse'}: ${pct(recent)} in the last ${ctx.config.recentDays} school days against ${pct(before)} before, ${delta > 0 ? 'up' : 'down'} ${Math.abs(delta).toFixed(1)} points.`
    return {
      headline: verdict,
      how: `Compares the last ${ctx.config.recentDays} school days with the ${ctx.config.baselineDays} before them. A move under 1 point counts as steady.`,
      visual: weeks.length >= 2 ? { kind: 'weekly', weeks: weeks.map(({ week, rate }) => ({ week, rate })), perWeek: 0 } : null,
      table: weeks.length
        ? { columns: ['Week of', 'Attendance', 'School days'], rows: [...weeks].reverse().map((w) => ({ cells: [fmtDay(w.week), pct(w.rate), w.days], link: null })) }
        : null,
    }
  },

  classes(s) {
    const rows = s.classes
      .map((c) => {
        const t = sum(s.ctx.rowsIn(s.days, (r) => r.classId === c.id))
        return { c, rate: t.marked ? t.rate : null, got: s.ctx.completeness(s.days, [c.id]) }
      })
      .sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity))
    const rated = rows.filter((r) => r.rate !== null)
    const low = rated[0]
    const high = rated.at(-1)
    return {
      headline: !low
        ? `No registers ${s.span}.`
        : rated.length === 1
          ? `Only ${low.c.name} sent registers ${s.span}: ${pct(low.rate)}.`
          : `${low.c.name} has the lowest attendance ${s.span} (${pct(low.rate)}); ${high.c.name} has the highest (${pct(high.rate)}).`,
      how: 'Each class’s own present and late marks over days marked. A class missing many registers has a less reliable figure.',
      visual: null,
      table: {
        columns: ['Class', 'Attendance', 'Registers received', 'Learners'],
        rows: rows.map((r) => ({ cells: [r.c.name, pct(r.rate), `${Math.round(r.got * 100)}%`, r.c.active], link: `/classes/${encodeURIComponent(r.c.id)}` })),
      },
    }
  },

  weekdays(s) {
    const rows = [1, 2, 3, 4, 5].map((wd) => {
      const t = sum(s.ctx.rowsIn(s.days.filter((d) => weekday(d) === wd), s.inScope))
      return { day: WEEKDAY_NAME[wd], marked: t.marked, absence: t.marked ? 100 - t.rate : null }
    })
    const seen = rows.filter((r) => r.absence !== null).sort((a, b) => b.absence - a.absence)
    const worst = seen[0]
    const gap = worst ? worst.absence - seen.at(-1).absence : 0
    return {
      headline: !worst
        ? `No registers ${s.span}.`
        : gap < 1
          ? `No day stands out in ${s.who} ${s.span}: absence is about the same on each.`
          : `${worst.day} is missed most in ${s.who} ${s.span}: ${pct(worst.absence)} of learner-days, against ${pct(seen.at(-1).absence)} on ${seen.at(-1).day}.`,
      how: `Absent marks divided by all marks for each weekday ${s.span}. Short periods rest on only one or a few of each day.`,
      visual: worst ? { kind: 'weekdays', rows: rows.map((r) => ({ day: r.day.slice(0, 3), absence: r.absence })), focus: worst.day.slice(0, 3) } : null,
      table: null,
    }
  },

  reasons(s) {
    const set = new Set(s.days)
    const by = new Map()
    for (const r of s.ctx.f.reasons) if (set.has(r.date) && s.ids.has(r.classId)) by.set(r.code, (by.get(r.code) ?? 0) + r.n)
    const total = [...by.values()].reduce((a, b) => a + b, 0)
    const rows = [...by].map(([code, value]) => ({ name: REASON[code] ?? code, value, of: total, code })).sort((a, b) => b.value - a.value)
    const given = rows.filter((r) => r.code !== 'UNKNOWN')
    const none = by.get('UNKNOWN') ?? 0
    return {
      headline: !total
        ? `No absences recorded in ${s.who} ${s.span}.`
        : `${n(total, 'absence')} in ${s.who} ${s.span}. ${given.length ? `The most common recorded reason is ${given[0].name.toLowerCase()} (${given[0].value}). ` : ''}${none ? `${Math.round((none / total) * 100)}% have no reason given.` : 'Every one has a reason.'}`,
      how: 'Counts the reason recorded on each absence. An absence with no reason is shown as such, not guessed.',
      visual: total ? { kind: 'bars', unit: 'absences', rows: rows.map(({ name, value, of }) => ({ name, value, of })) } : null,
      table: null,
    }
  },

  registers(s) {
    // today's registers may still be coming in
    const days = s.days.filter((d) => d < s.ctx.f.today)
    const rows = s.classes
      .filter((c) => c.active > 0)
      .map((c) => ({ c, missing: days.filter((d) => !s.ctx.classesMarked(d).has(c.id)) }))
      .sort((a, b) => b.missing.length - a.missing.length)
    const gaps = rows.filter((r) => r.missing.length)
    const total = gaps.reduce((a, r) => a + r.missing.length, 0)
    const shown = days.slice(-10)
    return {
      headline: !days.length
        ? 'There are no finished school days to check yet.'
        : total
          ? `${n(total, 'register')} ${total === 1 ? 'is' : 'are'} missing in ${s.who} ${s.span}, from ${gaps.length === 1 ? gaps[0].c.name : n(gaps.length, 'class', 'classes')}.`
          : `Every expected register has arrived for ${s.who} ${s.span}.`,
      how: `One register is expected per class per school day. Today is left out.${s.ctx.f.calendarConfigured ? '' : ' No school calendar is set, so only days when some register arrived are counted.'}`,
      visual: total
        ? { kind: 'grid', days: shown, rows: rows.slice(0, 12).map((r) => ({ name: r.c.name, cells: shown.map((d) => !r.missing.includes(d)) })) }
        : null,
      table: total
        ? {
            columns: ['Class', 'Missing', 'Most recent missing days'],
            rows: gaps.map((r) => ({ cells: [r.c.name, r.missing.length, list(r.missing.slice(-4).map(fmtDay))], link: `/classes/${encodeURIComponent(r.c.id)}` })),
          }
        : null,
    }
  },

  whatif(s, p) {
    const base = termOutlook(s.ctx, { classId: s.classId })
    if (!base)
      return {
        headline: 'A term projection needs term dates in the school calendar, school days still to come, and at least 10 days of registers.',
        how: 'Projects the term from the attendance so far and an assumed rate for the days left.',
        visual: null,
        table: null,
      }
    const rate = number(p.rate, Math.round(base.recentRate), 50, 100)
    const o = termOutlook(s.ctx, { classId: s.classId, assumeRate: rate })
    const reach = o.required > 100 ? `The ${o.target}% target can no longer be reached this term.` : o.required <= 0 ? `The ${o.target}% target is already secured.` : `Reaching ${o.target}% needs ${pct(o.required)} from here.`
    return {
      headline: `If ${s.who} attends at ${rate}% for the ${n(o.remainingDays, 'school day')} left, ${o.term} ends at ${pct(o.projected)}, ${o.projected >= o.target ? 'meeting' : 'below'} the ${o.target}% target. ${reach}`,
      how: `Attendance so far (${pct(o.rateSoFar)}) plus your assumed rate over the school days left in the calendar. The last two weeks averaged ${pct(o.recentRate)}. This is arithmetic, not a forecast of what will happen.`,
      settings: { rate },
      visual: { kind: 'projection', soFar: o.rateSoFar, recent: o.recentRate, projected: o.projected, target: o.target, required: o.required },
      table: null,
    }
  },
}

/** Answer one question, or null if there is no such question for this scope. */
export function answer(m, id, { classId = null, ...params } = {}) {
  const q = questionsFor({ classOnly: Boolean(classId) }).find((x) => x.id === id)
  if (!q) return null
  const s = slice(m, classId, q.params.includes('period') ? params : {})
  const out = ANSWER[id](s, params)
  return {
    id,
    question: q.label,
    params: q.params,
    asOf: m.facts.asOf,
    completeness: s.ctx.completeness(s.days, s.classes.filter((c) => c.active > 0).map((c) => c.id)),
    ...out,
    settings: { period: s.period.value, ...out.settings },
  }
}
