const DAY = new Intl.DateTimeFormat('en-KE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const LONG = new Intl.DateTimeFormat('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const SHORT = new Intl.DateTimeFormat('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const d = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00Z')

export const fmtDay = (iso: string) => DAY.format(d(iso))
export const fmtLong = (iso: string) => LONG.format(d(iso))
export const fmtShort = (iso: string) => SHORT.format(d(iso))
/** EAT timestamp → "12 Oct, 07:42" */
export const fmtStamp = (iso: string) => `${fmtShort(iso)}, ${iso.slice(11, 16)}`
export const pct = (v: number, digits = 1) => (Number.isFinite(v) ? `${v.toFixed(digits)}%` : '–')
/** Like pct but rounded down, for rates compared with a threshold: 89.96 shows as 89.9%, never 90.0%. */
export const pctDown = (v: number, digits = 1) => pct(Math.floor(v * 10 ** digits) / 10 ** digits, digits)
export const pp = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)} pts`

export function fmtMinutes(m: number) {
  if (!Number.isFinite(m)) return '–'
  if (m < 1) return `${Math.round(m * 60)} s`
  if (m < 60) return `${m.toFixed(m < 10 ? 1 : 0)} min`
  const h = m / 60
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} h`
  return `${(h / 24).toFixed(1)} days`
}

export const STATUS_LABEL = { PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent' } as const
export const STATUS_LETTER = { PRESENT: 'P', LATE: 'L', ABSENT: 'A' } as const
export const METHOD_LABEL = { PALM_VEIN: 'Palm vein', QR: 'QR card', AUTHORISED_MANUAL: 'Manual' } as const
export const REASON_LABEL = { ILLNESS: 'Illness', FAMILY: 'Family', WEATHER: 'Weather', UNKNOWN: 'Not given' } as const

/** One CSV cell. Text a spreadsheet would run as a formula (= + - @, tab, CR) gets a leading ' so it opens as plain text. */
function csvCell(c: string | number) {
  if (typeof c !== 'string') return String(c)
  const safe = /^[=+\-@\t\r]/.test(c) ? `'${c}` : c
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export function toCsv(rows: (string | number)[][]) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
}
export function downloadCsv(name: string, rows: (string | number)[][]) {
  // The byte-order mark makes Excel read the file as UTF-8 (names with accents, "·", "–").
  const blob = new Blob([String.fromCharCode(0xfeff) + toCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Some browsers start the download after click() returns, so free the URL a little later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 0 Sun … 6 Sat for a yyyy-mm-dd date */
export const weekdayOf = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00Z').getUTCDay()

/** Even ticks from lo to 100 for percentage axes that don't start at zero. */
export function pctTicks(lo: number) {
  const step = 100 - lo > 12 ? 5 : 2
  const start = Math.floor(lo / step) * step
  const out: number[] = []
  for (let v = start; v <= 100; v += step) out.push(v)
  return { domain: [start, 100] as [number, number], ticks: out }
}
