/*
 * Calendar-date helpers. Dates are 'YYYY-MM-DD' strings throughout the analytics: no time
 * zones, no Date objects crossing module boundaries. School days are reckoned in Nairobi time.
 */
const DAY = 86_400_000

const toUtc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (iso, n) => fromUtc(toUtc(iso) + n * DAY)
/** 0 = Sunday … 6 = Saturday */
export const weekday = (iso) => new Date(toUtc(iso)).getUTCDay()
export const isWeekday = (iso) => {
  const d = weekday(iso)
  return d >= 1 && d <= 5
}
/** Monday of the week the date falls in. */
export const weekStart = (iso) => addDays(iso, -((weekday(iso) + 6) % 7))
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY)

export function* eachDay(from, to) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d
}

export const todayInNairobi = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** '4 Nov' */
export const fmtDate = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`
/** 'Tue 4 Nov' */
export const fmtDay = (iso) => `${WEEKDAY_SHORT[weekday(iso)]} ${fmtDate(iso)}`
/** '3–7 Nov' or '28 Oct – 3 Nov' */
export function fmtRange(a, b) {
  if (a === b) return fmtDate(a)
  return a.slice(5, 7) === b.slice(5, 7) ? `${+a.slice(8, 10)}–${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`
}
