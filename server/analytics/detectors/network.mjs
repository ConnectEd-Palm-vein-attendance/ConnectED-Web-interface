/*
 * Across all schools (what a system administrator sees): how the network moved this week and
 * which schools and counties drove it, and schools far below their peers.
 */
import { attribute, mad, median, sum } from '../stats.mjs'

const nf = (f, o) => {
  const { keySuffix, ...rest } = o
  return {
    severity: 'MEDIUM',
    affected: 0,
    magnitude: 1,
    confidence: 1,
    period: { start: f.period.from, end: f.asOf },
    link: '/schools',
    classIds: [],
    ...rest,
    key: `${o.type}:NETWORK:${keySuffix ?? 'all'}`,
    schoolId: null,
    classId: null,
    studentId: null,
  }
}

export function networkChange(f, { recentDays = 5, baselineDays = 20, minPts = 2 } = {}) {
  const days = f.days
  if (days.length < recentDays + 10) return []
  const recent = new Set(days.slice(-recentDays))
  const base = new Set(days.slice(-(recentDays + baselineDays), -recentDays))
  const R = f.rows.filter((r) => recent.has(r.date))
  const B = f.rows.filter((r) => base.has(r.date))
  const sr = sum(R)
  const sb = sum(B)
  if (!sr.marked || !sb.marked) return []
  const delta = sr.rate - sb.rate
  if (Math.abs(delta) < minPts) return []
  const down = delta < 0
  const pick = (xs) => (down ? xs : [...xs].reverse()).filter((x) => (down ? x.contribution < 0 : x.contribution > 0)).slice(0, 3)
  const name = new Map(f.rows.map((r) => [r.schoolId, r.name]))
  const reporting = new Set(R.map((r) => r.schoolId)).size
  return [
    nf(f, {
      type: 'network_change',
      severity: delta <= -5 ? 'HIGH' : down ? 'MEDIUM' : 'LOW',
      affected: f.schools,
      magnitude: Math.abs(delta) / minPts,
      confidence: f.schools ? reporting / f.schools : 1,
      period: { start: days.at(-recentDays), end: days.at(-1) },
      evidence: {
        rate: sr.rate,
        baseline: sb.rate,
        delta,
        bySchool: pick(attribute(B, R, (r) => r.schoolId)).map((x) => ({ ...x, name: name.get(x.key) })),
        byCounty: pick(attribute(B, R, (r) => r.county)).map((x) => ({ ...x, name: x.key })),
        reporting,
        schools: f.schools,
      },
    }),
  ]
}

export function schoolOutlier(f) {
  const by = new Map()
  for (const r of f.rows) {
    const s = by.get(r.schoolId) ?? { schoolId: r.schoolId, name: r.name, county: r.county, rows: [] }
    s.rows.push(r)
    by.set(r.schoolId, s)
  }
  const rates = [...by.values()].map((s) => ({ ...s, ...sum(s.rows) })).filter((s) => s.marked >= 200)
  if (rates.length < 4) return []
  const m = median(rates.map((s) => s.rate))
  const cut = m - Math.max(5, 3 * 1.4826 * mad(rates.map((s) => s.rate)))
  return rates
    .filter((s) => s.rate < cut)
    .map((s) =>
      nf(f, {
        type: 'school_outlier',
        keySuffix: s.schoolId,
        schoolRef: s.schoolId,
        affected: 1,
        magnitude: (m - s.rate) / 5,
        link: '/schools',
        evidence: { school: s.name, county: s.county, schoolId: s.schoolId, rate: s.rate, median: m },
      }),
    )
}
