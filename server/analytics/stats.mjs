/* Small numeric helpers shared by the detectors. Rates are percentages (0–100). */

/** Attendance as everywhere in ConnectEd: (present + late) ÷ marked learner-days. */
export function sum(rows) {
  let marked = 0
  let attended = 0
  for (const r of rows) {
    marked += r.marked
    attended += r.present + r.late
  }
  return { marked, attended, rate: marked ? (attended / marked) * 100 : NaN }
}

export function groupBy(rows, keyFn) {
  const m = new Map()
  for (const r of rows) {
    const k = keyFn(r)
    let arr = m.get(k)
    if (!arr) m.set(k, (arr = []))
    arr.push(r)
  }
  return m
}

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
export function std(xs) {
  if (xs.length < 2) return NaN
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}
export function median(xs) {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const i = s.length >> 1
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
}
export const mad = (xs) => {
  const m = median(xs)
  return median(xs.map((x) => Math.abs(x - m)))
}
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const round1 = (x) => Math.round(x * 10) / 10

/**
 * Split a change in an overall rate into what each segment's own attendance did.
 *
 * With w = a segment's share of marked learner-days and r its rate, the overall change is
 * exactly
 *
 *     r' − r  =  Σ w_i' (r_i' − r_i)   +   Σ (w_i' − w_i) r_i
 *                └── rate effect ──┘       └── mix effect ──┘
 *
 * `contribution` is segment i's rate effect, in percentage points of the overall rate. The mix
 * effect (registers missing, a class joining or leaving the count) is NOT anyone's attendance
 * changing, so it is returned separately (`attribute(...).mix`) and never blamed on a segment.
 * A segment with no marks in one of the two periods has no rate change to report (0).
 */
export function attribute(beforeRows, afterRows, segFn) {
  const B = sum(beforeRows)
  const A = sum(afterRows)
  const out = []
  out.mix = 0
  if (!B.marked || !A.marked) return out
  const segs = new Map()
  const add = (rows, slot) => {
    for (const r of rows) {
      const k = segFn(r)
      const s = segs.get(k) ?? { key: k, before: { marked: 0, attended: 0 }, after: { marked: 0, attended: 0 } }
      s[slot].marked += r.marked
      s[slot].attended += r.present + r.late
      segs.set(k, s)
    }
  }
  add(beforeRows, 'before')
  add(afterRows, 'after')
  for (const s of segs.values()) {
    const rb = s.before.marked ? s.before.attended / s.before.marked : null
    const ra = s.after.marked ? s.after.attended / s.after.marked : null
    const wb = s.before.marked / B.marked
    const wa = s.after.marked / A.marked
    const both = rb !== null && ra !== null
    // a segment present on only one side shifts the mix; its rate is compared with nothing
    out.mix += both ? (wa - wb) * rb * 100 : (wa * (ra ?? 0) - wb * (rb ?? 0)) * 100
    out.push({
      key: s.key,
      contribution: both ? wa * (ra - rb) * 100 : 0,
      rateBefore: rb === null ? null : rb * 100,
      rateAfter: ra === null ? null : ra * 100,
      markedAfter: s.after.marked,
    })
  }
  out.sort((a, b) => a.contribution - b.contribution)
  return out
}
