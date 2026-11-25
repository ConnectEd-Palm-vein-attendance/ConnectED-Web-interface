/*
 * Can the numbers be trusted? Registers that didn't arrive, registers too perfect to be real,
 * capture devices that stopped syncing, and uploads the hub rejected. These come first in the
 * ranking when serious, because every other insight rests on them.
 */
import { daysBetween } from '../dates.mjs'
import { finding } from './context.mjs'

/** Expected class registers over the last 5 school days that never arrived (today excluded: still coming in). */
export function missingRegisters(ctx) {
  const window = ctx.days.filter((d) => d < ctx.f.today).slice(-5)
  if (window.length === 0 || ctx.expected.length === 0) return []
  const byClass = []
  for (const c of ctx.expected) {
    const missing = window.filter((d) => !ctx.classesMarked(d).has(c.id))
    if (missing.length) byClass.push({ classId: c.id, name: c.name, missing })
  }
  if (byClass.length === 0) return []
  const expected = window.length * ctx.expected.length
  const missingCount = byClass.reduce((a, x) => a + x.missing.length, 0)
  const share = missingCount / expected
  const silent = share === 1
  byClass.sort((a, b) => b.missing.length - a.missing.length)
  return [
    finding(ctx, {
      type: 'missing_registers',
      severity: share >= 0.3 ? 'HIGH' : byClass.some((x) => x.missing.length >= 2) ? 'MEDIUM' : 'LOW',
      affected: byClass.reduce((a, x) => a + (ctx.classById.get(x.classId)?.active ?? 0), 0),
      magnitude: Math.max(share * 5, 0.5),
      confidence: 1,
      period: { start: window[0], end: window.at(-1) },
      classIds: byClass.map((x) => x.classId),
      link: '/capture',
      evidence: {
        school: ctx.schoolName,
        missing: missingCount,
        expected,
        share,
        silent,
        days: window.length,
        calendarConfigured: ctx.f.calendarConfigured,
        byClass,
      },
    }),
  ]
}

/** A class marked 100% present for 10+ register days running: possibly filled in without a roll call. */
export function perfectRegisters(ctx) {
  const out = []
  for (const c of ctx.expected) {
    let run = 0
    for (let i = ctx.days.length - 1; i >= 0; i--) {
      const t = ctx.dayTotal(ctx.days[i], c.id)
      if (t.marked === 0) continue
      if (t.attended === t.marked && t.marked >= 10 && !hasLate(ctx, ctx.days[i], c.id)) run++
      else break
    }
    if (run < 10) continue
    out.push(
      finding(ctx, {
        type: 'perfect_register',
        classId: c.id,
        severity: 'LOW',
        affected: c.active,
        magnitude: run / 10,
        confidence: 1,
        link: `/classes/${c.id}`,
        evidence: { school: ctx.schoolName, className: c.name, days: run },
      }),
    )
  }
  return out
}
const hasLate = (ctx, d, classId) => ctx.rowsIn([d], (r) => r.classId === classId).some((r) => r.late > 0)

/** Devices that synced regularly and then stopped while school was in session. */
export function deviceSilence(ctx) {
  const out = []
  for (const b of ctx.f.batches) {
    if (b.batches < 3) continue
    const last = b.lastBatchAt.slice(0, 10)
    const missed = ctx.days.filter((d) => d > last && d < ctx.f.today).length
    if (missed < 3) continue
    const dev = ctx.f.devices.find((d) => d.deviceId === b.deviceId)
    out.push(
      finding(ctx, {
        type: 'device_silent',
        keySuffix: b.deviceId,
        severity: missed >= 5 ? 'HIGH' : 'MEDIUM',
        affected: (dev?.classIds ?? []).reduce((a, id) => a + (ctx.classById.get(id)?.active ?? 0), 0),
        magnitude: missed / 3,
        confidence: 1,
        classIds: dev?.classIds ?? [],
        link: '/capture',
        evidence: {
          school: ctx.schoolName,
          deviceId: b.deviceId,
          lastSync: b.lastBatchAt,
          daysSilent: daysBetween(last, ctx.f.asOf),
          schoolDaysMissed: missed,
          classes: (dev?.classIds ?? []).map((id) => ctx.className(id)),
        },
      }),
    )
  }
  return out
}

/** A device whose uploads the hub is rejecting in numbers this week. */
export function syncRejections(ctx) {
  const out = []
  for (const b of ctx.f.batches) {
    const rej = b.rejected7d ?? 0
    const acc = b.accepted7d ?? 0
    if (rej < 10 || rej / (rej + acc) < 0.05) continue
    const dev = ctx.f.devices.find((d) => d.deviceId === b.deviceId)
    out.push(
      finding(ctx, {
        type: 'sync_rejections',
        keySuffix: b.deviceId,
        severity: rej / (rej + acc) >= 0.2 ? 'HIGH' : 'MEDIUM',
        affected: rej,
        magnitude: (rej / (rej + acc)) * 10,
        confidence: 1,
        classIds: dev?.classIds ?? [],
        link: '/capture',
        evidence: { school: ctx.schoolName, deviceId: b.deviceId, rejected: rej, accepted: acc, share: rej / (rej + acc) },
      }),
    )
  }
  return out
}
