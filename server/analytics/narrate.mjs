/*
 * Turns findings into plain-English cards. Templates only: every number in a sentence comes
 * from the finding's evidence, so nothing is invented and every claim can be traced back.
 */
import { fmtDate, fmtDay, fmtRange } from './dates.mjs'

const pct = (x, d = 1) => `${x.toFixed(d)}%`
const pts = (x) => `${Math.abs(x).toFixed(1)} point${Math.abs(x).toFixed(1) === '1.0' ? '' : 's'}`
const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const share = (x) => `${Math.round(x * 100)}%`
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const REASON = { ILLNESS: 'illness', FAMILY: 'family reasons', WEATHER: 'weather', UNKNOWN: 'no reason given' }

const trust = (f) => (f.confidence < 0.9 ? ` Based on ${share(f.confidence)} of expected registers, so treat with care.` : '')
const where = (e) => (e.className ? `${e.className}` : e.school)

/** The segments a change came from, in words: "Form 2 East (−3.1 points) and boys (−2.4 points)". */
function drivers(e, delta) {
  const parts = []
  const total = Math.abs(delta)
  const c = (e.byClass ?? []).filter((x) => Math.abs(x.contribution) >= total * 0.2)
  if (c.length) parts.push(list(c.map((x) => `${x.name} (${x.contribution > 0 ? '+' : '−'}${pts(x.contribution)})`)))
  // Name a gender only when it moved clearly more than the other; a drop shared by everyone
  // would otherwise be "mostly from" whichever group happens to be larger or a little worse.
  const [g, other] = e.byGender ?? []
  const move = (x) => (x && x.rateBefore !== null && x.rateAfter !== null ? Math.abs(x.rateAfter - x.rateBefore) : null)
  const distinct = g && (!other || (move(g) - move(other) >= 5 && move(g) >= 1.5 * move(other)))
  if (g && distinct && Math.abs(g.contribution) >= total * 0.6 && g.rateBefore !== null && g.rateAfter !== null)
    parts.push(`${g.name}, whose attendance went from ${pct(g.rateBefore)} to ${pct(g.rateAfter)}`)
  return parts
}

const T = {
  week_change(f, e) {
    const up = e.delta > 0
    const title = `Attendance ${up ? 'up' : 'down'} ${pts(e.delta)} this week${e.className ? ` in ${e.className}` : ''}`
    let body = `${pct(e.rate)} over the last 5 school days (${fmtRange(f.period.start, f.period.end)}), against ${pct(e.baseline)} in the 4 weeks before.`
    const d = drivers(e, e.delta)
    if (d.length) body += ` ${up ? 'The rise' : 'Most of the drop'} came from ${list(d)}.`
    if (f.related?.some((r) => r.type === 'trend')) body += ' This continues a decline over several weeks.'
    return { title, body: body + trust(f) }
  },
  trend(f, e) {
    const title = `Attendance falling for ${e.weeks.length} weeks${e.className ? ` in ${e.className}` : ''}`
    let body = `Weekly attendance since the week of ${fmtDate(e.weeks[0].week)}: ${e.weeks.map((w) => pct(w.rate, 0)).join(' → ')}. That is a steady fall of about ${pts(e.perWeek)} a week, ${pts(e.drop)} in all.`
    // merged with this week's sudden-change card: keep its explanation
    const wk = f.related?.find((r) => r.type === 'week_change')?.evidence
    if (wk) {
      const d = drivers(wk, wk.delta)
      body += ` This week: ${pct(wk.rate)} against ${pct(wk.baseline)} in the 4 weeks before${d.length ? `, mostly from ${list(d)}` : ''}.`
    }
    return { title, body: body + trust(f) }
  },
  day_anomaly(f, e) {
    const title = `Unusually low attendance on ${fmtDay(e.date)}`
    let body = `${pct(e.rate)} attended, against a usual ${pct(e.usual)} on ${e.usualLabel}: ${n(e.absent, 'learner')} absent.`
    if (e.topReason && e.topReason.share >= 0.4) body += ` ${share(e.topReason.share)} of absences were recorded as ${REASON[e.topReason.code] ?? e.topReason.code}.`
    if (e.lowestClasses?.length) body += ` Lowest: ${list(e.lowestClasses.map((c) => `${c.name} (${pct(c.rate, 0)})`))}.`
    return { title, body: body + trust(f) }
  },
  weekday_effect(f, e) {
    return {
      title: `${e.weekday}s have the most absence`,
      body: `${pct(e.absence)} of learner-days are missed on ${e.weekday}s this term, against ${pct(e.others)} on other days.`,
    }
  },
  class_outlier(f, e) {
    return {
      title: `${e.className} is well below the rest of the school`,
      body: `${pct(e.rate)} attendance this term, against ${pct(e.median)} for a typical class at ${e.school}.${trust(f)}`,
    }
  },
  projection(f, e) {
    const reach = e.required > 100 ? `The ${e.target}% target can no longer be reached this term.` : `Reaching ${e.target}% would need ${pct(e.required)} on each of the ${e.remainingDays} remaining school days.`
    return {
      title: `On course to finish ${e.term} at ${pct(e.projected)}, below the ${e.target}% target`,
      body: `${pct(e.rateSoFar)} so far; ${pct(e.recentRate)} over the last two weeks. ${reach}`,
    }
  },
  silent_dropout(f, e) {
    const k = e.learners.length
    if (k === 1) {
      const l = e.learners[0]
      const what = l.streak >= e.threshold ? `Absent for the last ${l.streak} school days` : `Not on ${e.className}'s register for the last ${l.unmarkedDays} school days`
      return {
        title: `${l.name} (${e.className}) has not attended for ${e.threshold}+ school days`,
        body: `${what}${l.lastPresent ? `; last attended ${fmtDate(l.lastPresent)}` : ''}. Still listed as enrolled: check whether this learner has left the school or needs a home visit.`,
      }
    }
    const names = e.learners.slice(0, 4).map((l) => (l.streak >= e.threshold ? `${l.name} (${l.streak} days absent)` : `${l.name} (not on the register for ${l.unmarkedDays} days)`))
    return {
      title: `${k} learners in ${e.className} have not attended for ${e.threshold}+ school days`,
      body: `${list(names)}${k > 4 ? ` and ${k - 4} more` : ''}. Still listed as enrolled: check whether they have left the school or need a home visit.`,
    }
  },
  chronic(f, e) {
    const title = e.className
      ? `${n(e.count, 'learner')} in ${e.className} chronically absent`
      : `${n(e.count, 'learner')} chronically absent (${share(e.share)})`
    let body = `Below ${e.line}% attendance this term${e.className ? `: ${e.count} of ${e.of} in the class` : `, out of ${e.of}`}.`
    if (e.newly) body += ` ${n(e.newly, 'learner')} crossed the line in the last week.`
    if (!e.className && e.byClass?.length) body += ` Most are in ${list(e.byClass.slice(0, 3).map((c) => `${c.name} (${c.count})`))}.`
    return { title, body }
  },
  weekday_pattern(f, e) {
    const k = e.learners.length
    return {
      title: `${n(k, 'learner')} regularly miss${k === 1 ? 'es' : ''} ${e.weekday}s`,
      body: `Absent on most ${e.weekday}s but rarely on other days: ${list(e.learners.slice(0, 4).map((l) => `${l.name} (${l.className})`))}${k > 4 ? ` and ${k - 4} more` : ''}. A pattern like this often points to work, market days or transport.`,
    }
  },
  missing_registers(f, e) {
    if (e.silent)
      return {
        title: `No registers received from ${e.school} for ${n(e.days, 'school day')}`,
        body: `Nothing has arrived since before ${fmtDate(f.period.start)}. Check the capture devices and their connection.`,
      }
    return {
      title: `${n(e.missing, 'class register')} missing in the last ${n(e.days, 'school day')}`,
      body: `${share(e.share)} of expected registers did not arrive: ${list(e.byClass.slice(0, 4).map((c) => `${c.name} (${n(c.missing.length, 'day')})`))}${e.byClass.length > 4 ? ` and ${e.byClass.length - 4} more classes` : ''}. Figures for these classes are incomplete.${e.calendarConfigured ? '' : ' No school calendar is set, so only days when some register arrived are counted.'}`,
    }
  },
  perfect_register(f, e) {
    return {
      title: `${e.className} marked 100% present for ${e.days} days running`,
      body: `No absence or lateness at all for ${e.days} register days in a row is unusual. Worth checking that the roll is being called rather than filled in.`,
    }
  },
  device_silent(f, e) {
    return {
      title: `Device ${e.deviceId} has not synced for ${n(e.schoolDaysMissed, 'school day')}`,
      body: `Last upload ${fmtDate(e.lastSync.slice(0, 10))}${e.classes.length ? `; it captures ${list(e.classes)}` : ''}. Registers taken on it since then are not in these figures.`,
    }
  },
  sync_rejections(f, e) {
    return {
      title: `Many uploads from device ${e.deviceId} are being rejected`,
      body: `${e.rejected} of ${e.rejected + e.accepted} records (${share(e.share)}) were rejected by the sync service in the last 7 days. Check the device's clock, app version and class lists.`,
    }
  },
  network_change(f, e) {
    const up = e.delta > 0
    let body = `${pct(e.rate)} across ${n(e.reporting, 'school')} over the last 5 school days (${fmtRange(f.period.start, f.period.end)}), against ${pct(e.baseline)} in the 4 weeks before.`
    const s = e.bySchool.filter((x) => Math.abs(x.contribution) >= Math.abs(e.delta) * 0.2)
    if (s.length) body += ` ${up ? 'The rise' : 'Most of the drop'} came from ${list(s.map((x) => `${x.name} (${x.contribution > 0 ? '+' : '−'}${pts(x.contribution)})`))}.`
    if (e.reporting < e.schools) body += ` ${e.schools - e.reporting} of ${e.schools} schools sent no registers in this period.`
    return { title: `Attendance across all schools ${up ? 'up' : 'down'} ${pts(e.delta)} this week`, body }
  },
  school_outlier(f, e) {
    return {
      title: `${e.school} is well below other schools`,
      body: `${pct(e.rate)} attendance this term, against ${pct(e.median)} for a typical school${e.county ? ` (${e.county} County)` : ''}.`,
    }
  },
}

export function narrate(f) {
  const t = T[f.type]
  if (!t) throw new Error(`No wording for insight type ${f.type}`)
  return { ...f, ...t(f, f.evidence) }
}
