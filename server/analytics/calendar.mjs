/*
 * Which days registers are expected. Built from school_calendar (national rows plus the
 * school's own). A school day is a weekday inside a TERM and outside any HOLIDAY or CLOSURE.
 * With no TERM rows the calendar is "unconfigured" and callers fall back to the days on which
 * registers actually arrived, which can't reveal a school that has gone silent; the insights
 * say so.
 */
import { eachDay, isWeekday } from './dates.mjs'

export async function loadCalendar(db, schoolId) {
  const { rows } = await db.query(
    `SELECT id, school_id, kind, name, starts_on::text AS start, ends_on::text AS "end"
       FROM school_calendar WHERE school_id IS NULL OR school_id = $1 ORDER BY starts_on, id`,
    [schoolId],
  )
  return rows
}

export function makeCalendar(rows) {
  const terms = rows.filter((r) => r.kind === 'TERM')
  const breaks = rows.filter((r) => r.kind !== 'TERM')
  const inside = (d, r) => d >= r.start && d <= r.end

  const isSchoolDay = (d) => isWeekday(d) && terms.some((t) => inside(d, t)) && !breaks.some((b) => inside(d, b))

  const schoolDays = (from, to) => {
    const out = []
    for (const d of eachDay(from, to)) if (isSchoolDay(d)) out.push(d)
    return out
  }

  return {
    configured: terms.length > 0,
    terms,
    isSchoolDay,
    /**
     * The latest term that has had a school day by `today`, with those days. Null when none has:
     * no terms, only future ones, or a first term whose first school day is still to come.
     */
    periodFor(today) {
      for (const term of [...terms].reverse()) {
        if (term.start > today) continue
        const days = schoolDays(term.start, term.end < today ? term.end : today)
        if (days.length) return { term, days }
      }
      return null
    },
    /** The term in progress on `d`, else the latest one that ended before it. */
    termFor(d) {
      return terms.find((t) => inside(d, t)) ?? [...terms].reverse().find((t) => t.end < d) ?? null
    },
    schoolDays,
  }
}
