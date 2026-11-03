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

function csvCell(c: string | number) {
  if (typeof c !== 'string') return c
  // Neutralise spreadsheet formulas (CSV injection) before quoting.
  const safe = /^[=+\-@\t\r]/.test(c) ? `'${c}` : c
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export function toCsv(rows: (string | number)[][]) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n')
}
export function downloadCsv(name: string, rows: (string | number)[][]) {
  // BOM so Excel reads non-ASCII names as UTF-8.
  const blob = new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
