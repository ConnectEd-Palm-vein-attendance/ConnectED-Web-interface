import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { neonConfig, Pool } from '@neondatabase/serverless'
import ws from 'ws'
import { readFile } from 'node:fs/promises'

// Neon's serverless driver speaks Postgres over WebSockets on port 443, so it works on
// networks that block 5432. Same query API as `pg`.
neonConfig.webSocketConstructor = ws
export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })

const scrypt = promisify(crypto.scrypt)
const N = 16384

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = await scrypt(password, salt, 32, { N, r: 8, p: 1 })
  return `scrypt$${N}$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password, stored) {
  const [, n, salt, hash] = stored.split('$')
  const got = await scrypt(password, Buffer.from(salt, 'base64'), 32, { N: Number(n), r: 8, p: 1 })
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'base64'))
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
export function tempPassword() {
  for (;;) {
    const p = Array.from(crypto.randomBytes(12), (b) => ALPHABET[b % ALPHABET.length]).join('')
    if (/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)) return p
  }
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')

export async function migrate() {
  const sql = await readFile(new URL('./db/schema.sql', import.meta.url), 'utf8')
  await pool.query(sql)
}
