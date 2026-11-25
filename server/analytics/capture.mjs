/*
 * Capture & sync diagnostics from mirrored records: how long a check-in takes to reach the
 * server (synced_at − captured_at, attended records only: absences are marked at register
 * close), which capture method was used, and how each device and its upload batches are doing.
 * Kept apart from attendance rate on purpose: it measures the system, not the learners.
 */
export const LATENCY_BINS = ['Under 5 min', '5–15 min', '15–60 min', '1–4 hours', '4–24 hours', 'Over a day']

const LAT = (p = '') => `GREATEST(EXTRACT(EPOCH FROM (${p}synced_at - ${p}captured_at)) / 60, 0)`

export async function captureView(db, { schoolId, from, to, classId = null }) {
  const params = [schoolId, from, to, classId]
  const scope = `school_id = $1 AND date BETWEEN $2 AND $3 AND ($4::text IS NULL OR class_id = $4)`
  const [totals, bins, weekly, devices, batches] = await Promise.all([
    db.query(
      `SELECT count(*)::int AS records,
              count(*) FILTER (WHERE status <> 'ABSENT')::int AS checkins,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY ${LAT()}) FILTER (WHERE status <> 'ABSENT') AS median,
              percentile_cont(0.95) WITHIN GROUP (ORDER BY ${LAT()}) FILTER (WHERE status <> 'ABSENT') AS p95,
              max(${LAT()}) FILTER (WHERE status <> 'ABSENT') AS max,
              count(*) FILTER (WHERE status <> 'ABSENT' AND ${LAT()} <= 15)::int AS within15,
              count(*) FILTER (WHERE sync_attempt_count > 1)::int AS retried
         FROM attendance_records WHERE ${scope}`,
      params,
    ),
    db.query(
      `SELECT width_bucket(${LAT()}, ARRAY[5,15,60,240,1440]::float8[]) AS bin, count(*)::int AS n
         FROM attendance_records WHERE ${scope} AND status <> 'ABSENT' GROUP BY 1 ORDER BY 1`,
      params,
    ),
    db.query(
      `SELECT date_trunc('week', date)::date::text AS week,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY ${LAT()}) FILTER (WHERE status <> 'ABSENT') AS median,
              count(*) FILTER (WHERE status <> 'ABSENT')::int AS checkins,
              count(*) FILTER (WHERE status <> 'ABSENT' AND capture_method = 'PALM_VEIN')::int AS palm,
              count(*) FILTER (WHERE status <> 'ABSENT' AND capture_method = 'QR')::int AS qr,
              count(*) FILTER (WHERE status <> 'ABSENT' AND capture_method = 'AUTHORISED_MANUAL')::int AS manual
         FROM attendance_records WHERE ${scope} GROUP BY 1 ORDER BY 1`,
      params,
    ),
    db.query(
      `SELECT a.capture_device_id AS "deviceId", array_agg(DISTINCT COALESCE(c.name, a.class_id)) AS classes,
              count(*)::int AS records, max(a.date)::text AS "lastCapture", max(a.synced_at) AS "lastSync",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY ${LAT('a.')}) FILTER (WHERE a.status <> 'ABSENT') AS median,
              count(*) FILTER (WHERE a.status <> 'ABSENT' AND a.capture_method IS DISTINCT FROM 'PALM_VEIN')::int AS fallback,
              count(*) FILTER (WHERE a.status <> 'ABSENT')::int AS checkins
         FROM attendance_records a LEFT JOIN hub_classes c ON c.class_id = a.class_id
        WHERE a.school_id = $1 AND a.date BETWEEN $2 AND $3 AND ($4::text IS NULL OR a.class_id = $4)
        GROUP BY a.capture_device_id ORDER BY a.capture_device_id`,
      params,
    ),
    db.query(
      `SELECT device_id AS "deviceId", count(*)::int AS batches, sum(accepted)::int AS accepted, sum(duplicates)::int AS duplicates,
              sum(stale)::int AS stale, sum(rejected)::int AS rejected, sum(retried)::int AS retried, max(received_at) AS "lastBatchAt"
         FROM sync_batches WHERE school_id = $1 AND received_at >= $2::date AND received_at < ($3::date + 1) GROUP BY device_id`,
      [schoolId, from, to],
    ),
  ])
  const t = totals.rows[0]
  const checkins = t.checkins
  const binCount = new Map(bins.rows.map((b) => [Number(b.bin), b.n]))
  const byDevice = new Map(batches.rows.map((b) => [b.deviceId, b]))
  const num = (v) => (v === null || v === undefined ? null : Number(v))
  const iso = (v) => (v ? new Date(v).toISOString() : null)
  const share = (n, of) => (of ? (n / of) * 100 : null)
  const sync = { batches: 0, accepted: 0, duplicates: 0, stale: 0, rejected: 0, retried: 0 }
  for (const b of batches.rows) for (const k of Object.keys(sync)) sync[k] += b[k] ?? 0
  return {
    records: t.records,
    checkins,
    latency: { median: num(t.median), p95: num(t.p95), max: num(t.max), within15: share(t.within15, checkins) },
    bins: LATENCY_BINS.map((label, i) => ({ label, count: binCount.get(i) ?? 0, share: share(binCount.get(i) ?? 0, checkins) ?? 0 })),
    weekly: weekly.rows.map((w) => ({ week: w.week, medianMin: num(w.median), checkins: w.checkins, palm: share(w.palm, w.checkins), qr: share(w.qr, w.checkins), manual: share(w.manual, w.checkins) })),
    retried: t.retried,
    devices: devices.rows.map((d) => {
      const b = byDevice.get(d.deviceId)
      return {
        deviceId: d.deviceId,
        classes: d.classes,
        records: d.records,
        lastCapture: d.lastCapture,
        lastSync: iso(d.lastSync),
        medianMin: num(d.median),
        fallbackShare: share(d.fallback, d.checkins),
        batches: b?.batches ?? 0,
        rejected: b?.rejected ?? 0,
        duplicates: b?.duplicates ?? 0,
        lastBatchAt: iso(b?.lastBatchAt),
      }
    }),
    sync,
  }
}
