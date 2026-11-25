/*
 * An in-process Postgres (PGlite) with the real schema applied, behind the same small
 * { query, tx } surface lib.mjs exposes. Lets the SQL be tested without touching Neon.
 */
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const wrap = (c) => ({
  async query(sql, params) {
    const r = await c.query(sql, params)
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }
  },
})

export async function testDb() {
  const pg = new PGlite()
  await pg.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'))
  return {
    pg,
    ...wrap(pg),
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
    close: () => pg.close(),
  }
}
