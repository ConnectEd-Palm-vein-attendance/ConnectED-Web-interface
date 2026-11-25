/*
 * What a class teacher may see of the stored findings. Findings about their own class are
 * shown, except those that measure it against the rest of the school. A finding shared between
 * several classes is rebuilt from their class's part alone and marked `shared`: read-only,
 * because its follow-up belongs to the whole school. Everything else (whole-school figures)
 * is not theirs and is dropped. Pure.
 */
import { explain } from './explain.mjs'
import { narrate } from './narrate.mjs'

/** For each kind of shared finding: the evidence cut down to one class, or null if none of it is theirs. */
const NARROW = {
  missing_registers(e, classId) {
    const byClass = e.byClass.filter((c) => c.classId === classId)
    if (!byClass.length) return null
    const missing = byClass[0].missing.length
    const share = missing / e.days
    return { evidence: { ...e, byClass, missing, expected: e.days, share, silent: false }, affected: null }
  },
  weekday_pattern(e, classId) {
    const learners = e.learners.filter((l) => l.classId === classId)
    return learners.length ? { evidence: { ...e, learners }, affected: learners.length } : null
  },
  device_silent(e, classId, ctx) {
    return { evidence: { ...e, classes: [ctx.className(classId)] }, affected: null }
  },
  sync_rejections(e) {
    return { evidence: e, affected: null }
  },
}

/** The class teacher's version of a stored insight, or null if they may not see it. */
export function forClassTeacher(insight, classId, ctx) {
  if (!classId || !insight.classIds?.includes(classId)) return null
  // "well below the rest of the school" is a school-wide comparison, whatever it is cut down to
  if (insight.type === 'class_outlier') return null
  if (insight.classId === classId) return { ...insight, classIds: [classId], shared: false }
  const { visual, affected, confidence, related, ...evidence } = insight.evidence

  const narrow = NARROW[insight.type]
  if (insight.classId || !narrow || !ctx) return null
  const cut = narrow(evidence, classId, ctx)
  if (!cut) return null
  const base = {
    type: insight.type,
    classId: null,
    evidence: cut.evidence,
    confidence: confidence ?? 1,
    period: { start: insight.periodStart, end: insight.periodEnd },
  }
  const worded = narrate(base)
  const extra = explain({ ...ctx, expected: ctx.expected.filter((c) => c.id === classId) }, worded)
  const size = cut.affected ?? ctx.classById.get(classId)?.active ?? 0
  return {
    ...insight,
    classIds: [classId],
    shared: true,
    title: worded.title,
    body: worded.body,
    short: extra.short,
    action: extra.action,
    why: extra.why,
    evidence: { ...cut.evidence, affected: size, confidence: confidence ?? 1, visual: extra.visual },
    // a note written about the whole school may name other classes' learners
    statusNote: null,
  }
}
