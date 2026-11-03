import { migrate, pool } from './lib.mjs'

await migrate()
const { rows } = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1")
console.log('Schema applied. Tables:', rows.map((r) => r.table_name).join(', '))
await pool.end()
