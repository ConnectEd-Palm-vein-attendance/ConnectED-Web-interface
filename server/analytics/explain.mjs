/*
 * Turns a worded insight into something a person can act on and check:
 *
 *   theme   attendance | learners | data   (what kind of problem it is)
 *   short   a few words for lists and the headline ("Grade 3 down 18.4 pts this week")
 *   action  what to do about it, in plain verbs
 *   why     how the finding was reached, so it can be trusted or challenged
 *   visual  the numbers its chart is drawn from (kind + data), taken from the same facts
 *
 * Everything is derived from the evidence and the facts; nothing is guessed. Pure.
 */
import { WEEKDAY_NAME, weekday } from './dates.mjs'
import { groupBy, median, sum } from './stats.mjs'

const THEME = {
  week_change: 'attendance',
  trend: 'attendance',
  day_anomaly: 'attendance',
  weekday_effect: 'attendance',
  class_outlier: 'attendance',
  projection: 'attendance',
  network_change: 'attendance',
  school_outlier: 'attendance',
  silent_dropout: 'learners',
  chronic: 'learners',
  weekday_pattern: 'learners',
  missing_registers: 'data',
  perfect_register: 'data',
  device_silent: 'data',
  sync_rejections: 'data',
}

const pts = (x) => `${Math.abs(x).toFixed(1)} pts`
const pct = (x) => `${x.toFixed(1)}%`
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const scope = (e) => e.className ?? 'the school'
const Scope = (e) => e.className ?? 'Whole school'

/** A learner's last `n` marks, for status strips. */
const recentMarks = (ctx, id, n = 20) => (ctx.f.marks.get(id) ?? []).filter((m) => m.date <= ctx.f.asOf).slice(-n)

/** Daily rates for the school or one class over `days`; null where nothing was marked. */
const dailyRates = (ctx, days, classId) =>
  days.map((d) => {
    const t = ctx.dayTotal(d, classId)
    return { date: d, rate: t.marked ? t.rate : null }
  })

function weekdayAbsence(ctx) {
  return [1, 2, 3, 4, 5].map((wd) => {
    const s = sum(ctx.rowsIn(ctx.days.filter((d) => weekday(d) === wd)))
    return { day: WEEKDAY_NAME[wd].slice(0, 3), absence: s.marked ? 100 - s.rate : null }
  })
}

const SCHOOL = {
  week_change(ctx, i, e) {
    const down = e.delta < 0
    const span = ctx.config.recentDays + ctx.config.baselineDays
    const days = ctx.days.slice(-span)
    const recentFrom = ctx.days.at(-ctx.config.recentDays)
    const drivers = (i.classId ? e.byGender : e.byClass)?.map((x) => ({ name: x.name, value: x.contribution })) ?? []
    const named = drivers.filter((x) => Math.abs(x.value) >= Math.abs(e.delta) * 0.2).map((x) => x.name)
    return {
      short: `${Scope(e)} ${down ? 'down' : 'up'} ${pts(e.delta)} this week`,
      action: down
        ? `Ask ${named.length && !i.classId ? `the class teachers of ${list(named)}` : `the class teacher${i.classId ? '' : 's'}`} what changed this week (illness, an event, transport, fees) and follow up today's absent learners.`
        : 'Attendance improved: note what changed so it can be repeated.',
      why: `Compares the last ${ctx.config.recentDays} school days with the ${ctx.config.baselineDays} before. The breakdown splits the change into each group's own attendance change; days whose registers are missing are left out, not counted as absence.`,
      visual: { kind: 'change', series: dailyRates(ctx, days, i.classId ?? undefined), recentFrom, baseline: e.baseline, rate: e.rate, drivers, driverLabel: i.classId ? 'By gender' : 'By class' },
    }
  },
  trend(ctx, i, e) {
    return {
      short: `${Scope(e)} falling for ${e.weeks.length} weeks`,
      action: `This has built up over weeks, so a one-off reminder won't fix it: review the flagged learners in ${scope(e)} with the class teacher and agree who contacts each family.`,
      why: `A straight line fitted to the last ${e.weeks.length} weekly rates explains most of their movement, and the total fall (${pts(e.drop)}) is larger than normal week-to-week variation.`,
      visual: { kind: 'weekly', weeks: e.weeks.map((w) => ({ week: w.week, rate: w.rate })), perWeek: e.perWeek },
    }
  },
  day_anomaly(ctx, i, e) {
    const wd = weekday(e.date)
    const same = ctx.days.filter((d) => d <= e.date && (e.usualLabel === 'school days' || weekday(d) === wd)).slice(-9)
    return {
      short: `Low attendance on ${WEEKDAY_NAME[wd]}`,
      action: 'Find out what happened that day (weather, an event, illness going round) and make sure each absence has a reason recorded.',
      why: `Compares the day with the median of earlier ${e.usualLabel}; it is flagged only when the gap is at least 5 points and twice the usual spread.`,
      visual: { kind: 'days', days: dailyRates(ctx, same).map((x) => ({ ...x, focus: x.date === e.date })), usual: e.usual },
    }
  },
  weekday_effect(ctx, i, e) {
    return {
      short: `${e.weekday}s are worst`,
      action: `Look for a ${e.weekday} cause (market day, transport, timetable) and consider a reminder to parents the day before.`,
      why: `Absence on ${e.weekday}s this term against the average of the other weekdays.`,
      visual: { kind: 'weekdays', rows: weekdayAbsence(ctx), focus: e.weekday.slice(0, 3) },
    }
  },
  class_outlier(ctx, i, e) {
    const classes = ctx.expected
      .map((c) => ({ name: c.name, rate: sum(ctx.rowsIn(ctx.days, (r) => r.classId === c.id)).rate, focus: c.id === i.classId }))
      .filter((c) => Number.isFinite(c.rate))
    return {
      short: `${e.className} far below other classes`,
      action: `Meet ${e.className}'s teacher to go through the register and the flagged learners together.`,
      why: 'Compared with the median class, allowing for normal spread between classes (median absolute deviation).',
      visual: { kind: 'classes', classes, median: e.median },
    }
  },
  projection(ctx, i, e) {
    return {
      short: `Term heading for ${pct(e.projected)}`,
      action: `The remaining ${e.remainingDays} school days need ${pct(e.required)} attendance to reach ${e.target}%: focus on the classes and learners furthest below the line.`,
      why: 'Projects the term from the rate so far plus the last two weeks\' rate over the school days left in the calendar.',
      visual: { kind: 'projection', soFar: e.rateSoFar, recent: e.recentRate, projected: e.projected, target: e.target, required: e.required },
    }
  },
  silent_dropout(ctx, i, e) {
    const one = e.learners.length === 1
    return {
      short: one ? `${e.learners[0].name} absent ${Math.max(e.learners[0].streak, e.learners[0].unmarkedDays)} days` : `${e.learners.length} learners gone silent in ${e.className}`,
      action: `Contact the ${one ? 'family' : 'families'} today or arrange a home visit. If a learner has left the school, update the register so they stop counting as absent.`,
      why: `Absent, or not on the class register, for ${e.threshold} or more school days in a row while still enrolled.`,
      visual: { kind: 'learners', learners: e.learners.slice(0, 6).map((l) => ({ name: l.name, id: l.studentId, marks: recentMarks(ctx, l.studentId) })) },
    }
  },
  chronic(ctx, i, e) {
    if (!i.classId)
      return {
        short: `${e.count} chronically absent`,
        action: `Start with the classes with the most (${list(e.byClass.slice(0, 3).map((c) => c.name))}): contact guardians, lowest attendance first, and record a reason for each absence.`,
        why: `Learners with at least 10 days marked whose attendance this term is below ${e.line}% (the school's rule).`,
        visual: { kind: 'bars', unit: 'learners', rows: e.byClass.map((c) => ({ name: c.name, value: c.count, of: c.of })) },
      }
    return {
      short: `${e.count} chronically absent in ${e.className}`,
      action: 'Contact the guardians of these learners, lowest attendance first, and agree a plan with the class teacher.',
      why: `Learners with at least 10 days marked whose attendance this term is below ${e.line}%.`,
      visual: { kind: 'learners', learners: e.learners.slice(0, 6).map((l) => ({ name: l.name, id: l.studentId, rate: l.rate, marks: recentMarks(ctx, l.studentId) })) },
    }
  },
  weekday_pattern(ctx, i, e) {
    return {
      short: e.learners.length === 1 ? `${e.learners[0].name} misses ${e.weekday}s` : `${e.learners.length} learners miss ${e.weekday}s`,
      action: `Talk with ${e.learners.length === 1 ? 'the learner and their guardian' : 'these learners and their guardians'} about ${e.weekday}s; a regular cause (work, a market day, transport) is often easy to find.`,
      why: `Absent on most ${e.weekday}s this term but rarely on other days.`,
      visual: { kind: 'learners', focusWeekday: WEEKDAY_NAME.indexOf(e.weekday), learners: e.learners.slice(0, 6).map((l) => ({ name: l.name, id: l.studentId, marks: recentMarks(ctx, l.studentId) })) },
    }
  },
  missing_registers(ctx, i, e) {
    const window = ctx.days.filter((d) => d < ctx.f.today).slice(-e.days)
    const missing = new Map(e.byClass.map((c) => [c.classId, new Set(c.missing)]))
    return {
      short: e.silent ? 'No registers arriving' : `${e.missing} registers missing`,
      action: e.silent
        ? 'Call the school now: no registers have arrived at all. Check the capture phones are charged, signed in and have signal.'
        : `Ask ${list(e.byClass.slice(0, 3).map((c) => c.name))} to take and send their registers, and check their capture phones are syncing.`,
      why: 'Every class with learners is expected to send a register on each school day in the calendar. Today is left out while registers are still coming in.',
      visual: { kind: 'grid', days: window, rows: ctx.expected.map((c) => ({ name: c.name, cells: window.map((d) => !missing.get(c.id)?.has(d)) })).sort((a, b) => a.cells.filter(Boolean).length - b.cells.filter(Boolean).length).slice(0, 8) },
    }
  },
  perfect_register(ctx, i, e) {
    const days = ctx.days.slice(-(e.days + 5))
    return {
      short: `${e.className} 100% for ${e.days} days`,
      action: `Spot-check ${e.className}'s roll call in person; a register filled in without calling names hides real absences.`,
      why: `No absence or lateness at all for ${e.days} register days in a row is very unlikely for a real class.`,
      visual: { kind: 'days', days: dailyRates(ctx, days, i.classId).map((x, k) => ({ ...x, focus: k >= days.length - e.days })), usual: null },
    }
  },
  device_silent(ctx, i, e) {
    return {
      short: `Device ${e.deviceId} silent`,
      action: `Check device ${e.deviceId} (${list(e.classes)}) is charged, signed in and has signal, and that it is still assigned to the class.`,
      why: 'The device synced regularly and then sent nothing on school days since.',
      visual: { kind: 'stat', items: [{ label: 'School days missed', value: e.schoolDaysMissed }, { label: 'Days since last sync', value: e.daysSilent }] },
    }
  },
  sync_rejections(ctx, i, e) {
    return {
      short: `Device ${e.deviceId} uploads rejected`,
      action: `Check device ${e.deviceId}'s date and time, app version and class lists; rejected records are not in the register until fixed.`,
      why: 'Share of records the sync service rejected from this device in the last 7 days.',
      visual: { kind: 'split', parts: [{ label: 'Accepted', value: e.accepted }, { label: 'Rejected', value: e.rejected, bad: true }] },
    }
  },
}

/** Extras for a school insight. `ctx` is the detector context it was found in. */
export function explain(ctx, i) {
  const f = SCHOOL[i.type]
  const out = f ? f(ctx, i, i.evidence) : {}
  return { theme: THEME[i.type] ?? 'attendance', short: out.short ?? i.title, action: out.action ?? null, why: out.why ?? null, visual: out.visual ?? null }
}

/** Extras for an all-schools insight, from the network facts. */
export function explainNetwork(facts, i) {
  const e = i.evidence
  if (i.type === 'network_change') {
    const byDay = groupBy(facts.rows, (r) => r.date)
    const days = facts.days.slice(-25)
    return {
      theme: 'attendance',
      short: `All schools ${e.delta < 0 ? 'down' : 'up'} ${pts(e.delta)} this week`,
      action: e.bySchool?.length ? `Contact the head teachers of ${list(e.bySchool.slice(0, 3).map((s) => s.name))}, where most of the change came from.` : 'Check which schools changed most.',
      why: 'Compares the last 5 school days across all reporting schools with the 20 before, split into each school\'s own change.',
      visual: {
        kind: 'change',
        series: days.map((d) => ({ date: d, rate: sum(byDay.get(d) ?? []).rate || null })),
        recentFrom: facts.days.at(-5),
        baseline: e.baseline,
        rate: e.rate,
        drivers: (e.bySchool ?? []).map((x) => ({ name: x.name, value: x.contribution })),
        driverLabel: 'By school',
      },
    }
  }
  if (i.type === 'school_outlier') {
    const rates = [...groupBy(facts.rows, (r) => r.schoolId)].map(([id, rows]) => ({ name: rows[0].name, rate: sum(rows).rate, focus: id === e.schoolId }))
    return {
      theme: 'attendance',
      short: `${e.school} far below other schools`,
      action: `Contact ${e.school}'s head teacher to understand what is behind it.`,
      why: 'Compared with the median school this term, allowing for normal spread between schools.',
      visual: { kind: 'classes', classes: rates, median: e.median ?? median(rates.map((r) => r.rate)) },
    }
  }
  return { theme: THEME[i.type] ?? 'attendance', short: i.title, action: null, why: null, visual: null }
}

