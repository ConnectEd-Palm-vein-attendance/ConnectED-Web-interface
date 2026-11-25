/*
 * Keeps att_daily (class × day × gender totals) equal to attendance_records. Only the days
 * listed in att_dirty are recomputed, so the cost follows what changed, not the table size.
 * Claiming the dirty days and rewriting their totals is one transaction: a crash leaves the
 * days dirty and the next run redoes them.
 */
export async function refreshRollup(db, schoolId) {
  return db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM att_dirty WHERE school_id = $1 RETURNING date::text AS date', [schoolId])
    if (rows.length === 0) return 0
    const dates = rows.map((r) => r.date)
    await t.query('DELETE FROM att_daily WHERE school_id = $1 AND date = ANY($2::date[])', [schoolId, dates])
    await t.query(
      `INSERT INTO att_daily (school_id, class_id, date, gender, marked, present, late, absent)
       SELECT a.school_id, a.class_id, a.date, COALESCE(l.gender, ''),
              count(*),
              count(*) FILTER (WHERE a.status = 'PRESENT'),
              count(*) FILTER (WHERE a.status = 'LATE'),
              count(*) FILTER (WHERE a.status = 'ABSENT')
         FROM attendance_records a
         LEFT JOIN learners l ON l.student_id = a.student_id
        WHERE a.school_id = $1 AND a.date = ANY($2::date[])
        GROUP BY a.school_id, a.class_id, a.date, COALESCE(l.gender, '')`,
      [schoolId, dates],
    )
    return dates.length
  })
}

/** Mark every day a school has data for as dirty: used after a learner's gender is corrected. */
export async function markAllDirty(db, schoolId) {
  await db.query(
    `INSERT INTO att_dirty (school_id, date) SELECT DISTINCT school_id, date FROM attendance_records WHERE school_id = $1 ON CONFLICT DO NOTHING`,
    [schoolId],
  )
}
