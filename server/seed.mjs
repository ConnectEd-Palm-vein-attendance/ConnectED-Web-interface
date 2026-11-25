// Development only: creates the five demo accounts with a shared, publicly known password.
import { SCHOOLS } from '../src/data/schools.ts'
import { hashPassword, pool } from './lib.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo accounts in production.')
  process.exit(1)
}

const DEMO_PASSWORD = 'ConnectEd#2026'
const SCHOOL = 'SCH-0001'
const demo = [
  ['Wanjiru Kamau', 'sysadmin@connected.demo', 'SYSTEM_ADMIN', null, null],
  ['Grace Achieng', 'schooladmin@mwangaza.demo', 'SCHOOL_ADMIN', SCHOOL, null],
  ['R. Mutua', 'headteacher@mwangaza.demo', 'HEAD_TEACHER', SCHOOL, null],
  ['N. Chege', 'teacher@mwangaza.demo', 'CLASS_TEACHER', SCHOOL, 'CLS-G5'],
  ['J. Otieno', 'counsellor@mwangaza.demo', 'COUNSELLOR', SCHOOL, null],
  // a second school, so school-scoping can be seen working
  ['Peter Mwikali', 'schooladmin@baraka.demo', 'SCHOOL_ADMIN', 'SCH-0002', null],
  ['Esther Nzuki', 'headteacher@baraka.demo', 'HEAD_TEACHER', 'SCH-0002', null],
]

// same list the dashboard uses, so ids and names can't drift
for (const sc of SCHOOLS) {
  await pool.query(
    `INSERT INTO schools (school_id, name, county, constituency, ward, hub_school_id) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (school_id) DO UPDATE SET name = EXCLUDED.name, county = EXCLUDED.county, constituency = EXCLUDED.constituency, ward = EXCLUDED.ward,
       hub_school_id = COALESCE(schools.hub_school_id, EXCLUDED.hub_school_id)`,
    // the same mapping schema.sql applies: SCH-0001 is the hub's SCH01
    [sc.school_id, sc.name, sc.county, sc.constituency ?? null, sc.ward ?? null, /^SCH-000[1-5]$/.test(sc.school_id) ? `SCH0${sc.school_id.slice(-1)}` : null],
  )
}

const hash = await hashPassword(DEMO_PASSWORD)
let added = 0
for (const [name, email, role, school, cls] of demo) {
  const r = await pool.query(
    `INSERT INTO users (name, email, role, school_id, class_id, must_change_password, password_hash, created_by)
     VALUES ($1,$2,$3,$4,$5,false,$6,'seed') ON CONFLICT (email) DO NOTHING`,
    [name, email, role, school, cls, hash],
  )
  added += r.rowCount
}
console.log(`Seeded ${added} new demo account(s); ${demo.length - added} already existed.`)
await pool.end()
