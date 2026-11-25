/*
 * Test data for trying the live dashboard without a hub. Development only.
 *
 *   npm run db:demo            load test term dates and a simulated Term 3 of registers
 *   npm run db:demo -- --clear remove everything this script added (rules and real data untouched)
 *
 * Everything it writes is marked so it can be removed exactly: learner ids start with DEMO-,
 * attendance client_mutation_ids with demo:, devices with DEMO-, calendar names end in
 * "(test dates)", and learner names are flagged name_simulated. The registers carry planted
 * patterns, so every kind of insight has something to find:
 *
 *   Mwangaza (SCH-0001)  Grade 3 attendance crashes this week · Grade 5: one learner absent 12
 *                        days, one who misses Mondays · Grade 6 declining for 6 weeks · Grade 7
 *                        registers missing on 3 recent days · Grade 2 marked 100% for 3 weeks ·
 *                        Grade 8: five chronically absent learners · one phone uploads hours late
 *                        and has rejected batches
 *   Baraka   (SCH-0002)  a steadier school with one learner gone silent, so the all-schools view
 *                        has a comparison
 */
import { pathToFileURL } from 'node:url'
import { applyAttendance, applyLearners } from './mirror.mjs'
import { addDays, eachDay, isWeekday, todayInNairobi, weekday } from './analytics/dates.mjs'

export const TEST_CALENDAR = [
  { kind: 'TERM', name: 'Term 1 2026 (test dates)', start: '2026-01-05', end: '2026-04-02' },
  { kind: 'TERM', name: 'Term 2 2026 (test dates)', start: '2026-04-27', end: '2026-07-31' },
  { kind: 'TERM', name: 'Term 3 2026 (test dates)', start: '2026-08-24', end: '2026-11-27' },
  { kind: 'HOLIDAY', name: 'Labour Day (test dates)', start: '2026-05-01', end: '2026-05-01' },
  { kind: 'HOLIDAY', name: 'Madaraka Day (test dates)', start: '2026-06-01', end: '2026-06-01' },
  { kind: 'HOLIDAY', name: 'Term 3 half-term (test dates)', start: '2026-10-07', end: '2026-10-09' },
  { kind: 'HOLIDAY', name: 'Mashujaa Day (test dates)', start: '2026-10-20', end: '2026-10-20' },
]

const FIRST_F = ['Achieng', 'Wanjiru', 'Mumbua', 'Chebet', 'Nafula', 'Akinyi', 'Njeri', 'Mwende', 'Jepkosgei', 'Atieno', 'Wairimu', 'Nekesa', 'Kanini', 'Adhiambo', 'Muthoni', 'Naliaka']
const FIRST_M = ['Otieno', 'Kamau', 'Mutua', 'Kiprono', 'Wafula', 'Onyango', 'Mwangi', 'Kioko', 'Kiplagat', 'Ochieng', 'Njoroge', 'Barasa', 'Musyoka', 'Omondi', 'Kariuki', 'Simiyu']
const LAST = ['Mutiso', 'Ndungu', 'Owino', 'Korir', 'Wekesa', 'Kilonzo', 'Nyaga', 'Odhiambo', 'Rotich', 'Makokha', 'Muli', 'Gitau', 'Okoth', 'Langat', 'Wanyama', 'Nzioka', 'Kimani', 'Oduor']

const SCHOOLS = [
  { id: 'SCH-0001', prefix: 'CLS-G', plants: true, seed: 11 },
  { id: 'SCH-0002', prefix: 'CLS-B-G', plants: false, seed: 29 },
]
const PER_CLASS = 32

function prng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (r, xs) => xs[Math.floor(r() * xs.length)]

function schoolDays(from, to) {
  const breaks = TEST_CALENDAR.filter((c) => c.kind !== 'TERM')
  const out = []
  for (const d of eachDay(from, to)) if (isWeekday(d) && !breaks.some((b) => d >= b.start && d <= b.end)) out.push(d)
  return out
}

/** Classes, learners, registers and upload batches for one school, up to `today`. Pure. */
export function generateSchool({ id, prefix, plants, seed }, today) {
  const r = prng(seed)
  const term = TEST_CALENDAR[2]
  const days = schoolDays(term.start, today < term.end ? today : term.end)
  const last = (n) => days.slice(-n)
  const classes = [1, 2, 3, 4, 5, 6, 7, 8].map((g) => ({ class_id: `${prefix}${g}`, name: `Grade ${g}`, form: g, stream: '' }))
  const learners = []
  for (const c of classes)
    for (let i = 0; i < PER_CLASS; i++) {
      const female = r() < 0.5
      learners.push({
        student_id: `DEMO-${id}-G${c.form}-${String(i + 1).padStart(2, '0')}`,
        class_id: c.class_id,
        admission_no: String(1000 * c.form + i + 1 + (id === 'SCH-0002' ? 50000 : 0)),
        gender: female ? 'F' : 'M',
        name: `${pick(r, female ? FIRST_F : FIRST_M)} ${pick(r, LAST)}`,
        name_simulated: true,
        status: 'ACTIVE',
        consent: r() < 0.9 ? 'GRANTED' : 'UNKNOWN',
        version: 1,
      })
    }

  const g = (n) => `${prefix}${n}`
  const crashDays = new Set(last(4))
  const missing = new Set(plants ? [last(5)[0], last(5)[2], last(5)[3]] : [])
  const perfect = new Set(plants ? last(15) : [])
  const declineFrom = days.length - 30
  const latePhone = plants ? `DEMO-PH-${id}-G4` : null

  const rows = []
  const batches = new Map()
  for (const l of learners) {
    const n = Number(l.student_id.slice(-2))
    const form = Number(l.class_id.slice(prefix.length))
    let base = 0.975 - r() * 0.04
    if (plants && l.class_id === g(8) && n <= 5) base = 0.76
    for (const [k, d] of days.entries()) {
      if (plants && l.class_id === g(7) && missing.has(d)) continue // no register that day
      let p = base - (weekday(d) === 1 ? 0.015 : 0)
      if (plants && l.class_id === g(3) && crashDays.has(d)) p = 0.68
      if (plants && l.class_id === g(6) && k >= declineFrom) p -= ((k - declineFrom) / 30) * 0.16
      let absent = r() > p
      if (plants && l.class_id === g(2) && perfect.has(d)) absent = false
      if (plants && l.student_id.endsWith(`G5-01`) && k >= days.length - 12) absent = true
      if (plants && l.student_id.endsWith(`G5-02`)) absent = weekday(d) === 1 ? r() < 0.9 : r() < 0.03
      if (!plants && l.student_id.endsWith(`G4-07`) && k >= days.length - 11) absent = true
      const late = !absent && !(plants && l.class_id === g(2) && perfect.has(d)) && r() < 0.05
      const device = `DEMO-PH-${id}-G${form}`
      const capMin = absent ? 330 : late ? 315 + Math.floor(r() * 40) : 270 + Math.floor(r() * 40) // minutes after 00:00 UTC (07:30–08:10 Nairobi)
      const delayMin = device === latePhone && k >= days.length - 10 ? 90 + Math.floor(r() * 300) : 1 + Math.floor(r() * (r() < 0.9 ? 8 : 60))
      const captured = new Date(Date.parse(`${d}T00:00:00Z`) + capMin * 60_000)
      const synced = new Date(captured.getTime() + delayMin * 60_000)
      const roll = r()
      rows.push({
        date: d,
        student_id: l.student_id,
        class_id: l.class_id,
        status: absent ? 'ABSENT' : late ? 'LATE' : 'PRESENT',
        reason_code: absent ? (roll < 0.4 ? 'ILLNESS' : roll < 0.6 ? 'FAMILY' : roll < 0.7 ? 'WEATHER' : null) : null,
        capture_method: absent ? null : roll < 0.8 ? 'PALM_VEIN' : roll < 0.95 ? 'QR' : 'AUTHORISED_MANUAL',
        captured_at: captured.toISOString(),
        synced_at: synced.toISOString(),
        client_mutation_id: `demo:${l.student_id}:${d}`,
        capture_device_id: device,
        sync_attempt_count: delayMin > 60 ? 2 + Math.floor(r() * 2) : 1,
      })
      const bk = `${device}|${d}`
      const b = batches.get(bk) ?? { device_id: device, received_at: synced.toISOString(), accepted: 0, duplicates: 0, stale: 0, rejected: 0, retried: 0 }
      b.accepted++
      if (synced.toISOString() > b.received_at) b.received_at = synced.toISOString()
      if (delayMin > 60) b.retried++
      batches.set(bk, b)
    }
  }
  let hub = 0
  const syncBatches = [...batches.values()].map((b) => {
    if (b.device_id === latePhone && b.received_at >= `${addDays(today, -7)}`) b.rejected = 2 + Math.floor(r() * 4)
    if (r() < 0.15) b.duplicates = 1 + Math.floor(r() * 3)
    return { ...b, hub_id: 9_000_000_000_000 + (seed * 100_000) + ++hub }
  })
  return { classes, learners, rows, syncBatches, days }
}

export async function clearDemo(db) {
  const ids = SCHOOLS.map((s) => s.id)
  await db.tx(async (t) => {
    await t.query(`DELETE FROM attendance_records WHERE client_mutation_id LIKE 'demo:%'`)
    await t.query(`DELETE FROM sync_batches WHERE device_id LIKE 'DEMO-%'`)
    await t.query(`DELETE FROM learner_state WHERE student_id LIKE 'DEMO-%'`)
    await t.query(`DELETE FROM learners WHERE student_id LIKE 'DEMO-%'`)
    // summaries for these schools are rebuilt from whatever real records remain
    await t.query(`DELETE FROM att_daily WHERE school_id = ANY($1::text[])`, [ids])
    await t.query(`INSERT INTO att_dirty (school_id, date) SELECT DISTINCT school_id, date FROM attendance_records WHERE school_id = ANY($1::text[]) ON CONFLICT DO NOTHING`, [ids])
    await t.query(`DELETE FROM hub_classes c WHERE c.school_id = ANY($1::text[]) AND c.class_id LIKE ANY(ARRAY['CLS-G_','CLS-B-G_'])
                     AND NOT EXISTS (SELECT 1 FROM learners l WHERE l.class_id = c.class_id)`, [ids])
    await t.query(`DELETE FROM insights WHERE school_id = ANY($1::text[]) OR school_id IS NULL`, [ids])
    await t.query(`DELETE FROM school_calendar WHERE name LIKE '%(test dates)'`)
    await t.query(`DELETE FROM analytics_runs`)
  })
}

export async function loadDemo(db, { today = todayInNairobi(), log = console.log } = {}) {
  await clearDemo(db)
  for (const c of TEST_CALENDAR)
    await db.query(`INSERT INTO school_calendar (school_id, kind, name, starts_on, ends_on) VALUES (NULL, $1, $2, $3, $4)`, [c.kind, c.name, c.start, c.end])
  for (const s of SCHOOLS) {
    const exists = (await db.query('SELECT 1 FROM schools WHERE school_id = $1', [s.id])).rows[0]
    if (!exists) {
      log(`Skipping ${s.id}: not in the schools table (run npm run db:seed first).`)
      continue
    }
    const d = generateSchool(s, today)
    await db.tx(async (t) => {
      await t.query(
        `INSERT INTO hub_classes (class_id, school_id, name, form, stream)
         SELECT x.class_id, $1, x.name, x.form, x.stream FROM jsonb_to_recordset($2::jsonb) AS x(class_id text, name text, form integer, stream text)
         ON CONFLICT (class_id) DO UPDATE SET name = EXCLUDED.name, form = EXCLUDED.form WHERE hub_classes.school_id = EXCLUDED.school_id`,
        [s.id, JSON.stringify(d.classes)],
      )
      await applyLearners(t, s.id, d.learners)
    })
    for (let i = 0; i < d.rows.length; i += 3000) await db.tx((t) => applyAttendance(t, s.id, d.rows.slice(i, i + 3000)))
    await db.query(
      `INSERT INTO sync_batches (school_id, hub_id, device_id, received_at, accepted, duplicates, stale, rejected, retried)
       SELECT $1, x.hub_id, x.device_id, x.received_at, x.accepted, x.duplicates, x.stale, x.rejected, x.retried
         FROM jsonb_to_recordset($2::jsonb) AS x(hub_id bigint, device_id text, received_at timestamptz, accepted int, duplicates int, stale int, rejected int, retried int)
       ON CONFLICT DO NOTHING`,
      [s.id, JSON.stringify(d.syncBatches)],
    )
    log(`${s.id}: ${d.classes.length} classes, ${d.learners.length} learners, ${d.rows.length.toLocaleString()} register marks over ${d.days.length} school days.`)
  }
}

// ---------------------------------------------------------------- CLI
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to load test data in production.')
    process.exit(1)
  }
  const { db, pool } = await import('./lib.mjs')
  const { runAll } = await import('./analytics/engine.mjs')
  if (process.argv.includes('--clear')) {
    await clearDemo(db)
    await runAll(db, { log: { info() {}, warn: console.warn, error: console.error } })
    console.log('Test data and test calendar removed.')
  } else {
    await loadDemo(db)
    console.log('Analysing…')
    const out = await runAll(db)
    for (const s of out.schools ?? []) if (s.insights) console.log(`  ${s.schoolId}: ${s.insights} insights`)
    console.log('Done. Sign in and open School overview.')
  }
  await pool.end()
}
