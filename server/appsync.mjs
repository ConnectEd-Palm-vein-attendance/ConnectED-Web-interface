/*
 * Reads the AWS AppSync API (the phone repo's infra/appsync/template.yaml) in the shape
 * mirror.mjs pulls: get(path) for a school's catalog, directory changes, attendance changes and
 * sync events. Server-side only: the API key lives in this process's environment and is never
 * sent to a browser. Read-only: learners can't be changed from the web in this mode yet.
 *
 *   directory   there is no change feed, so every pull lists all learners; the mirror applies
 *               only higher versions.
 *   attendance  paged by change key (when AppSync stored the mark). The index behind it is
 *               eventually consistent, so each new pull re-reads a window before the newest mark
 *               seen; the mirror ignores what it already has (the newer capture wins there too).
 *   sync events AppSync keeps none.
 */
import { HubError } from './hub.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const BUSY = /Throttl|ProvisionedThroughput|LimitExceeded|InternalServer|InternalFailure|ServiceUnavailable/i
const MAX_PAGES = 1000
// fixed text: a mistyped value may be the key, so it is never repeated
const BAD_URL = 'APPSYNC_URL is not valid. It must be the AppSync GraphQL address, starting with https://'

const STUDENTS = `query ($schoolId: ID!, $limit: Int, $nextToken: String) { listStudents(schoolId: $schoolId, limit: $limit, nextToken: $nextToken) {
  items { studentId classId admissionNo gender name nameSimulated status consent version } nextToken } }`
const CLASSES = `query ($schoolId: ID!, $limit: Int, $nextToken: String) { listClasses(schoolId: $schoolId, limit: $limit, nextToken: $nextToken) {
  items { classId name form stream } nextToken } }`
const CHANGES = `query ($schoolId: ID!, $after: String, $limit: Int) { listAttendanceChanges(schoolId: $schoolId, after: $after, limit: $limit) {
  items { studentId classId date status reasonCode captureMethod capturedAt syncedAt changeKey clientMutationId captureDeviceId syncAttemptCount } nextToken } }`

const encode = (c) => Buffer.from(JSON.stringify(c)).toString('base64url')
/** A checkpoint this client wrote, else the start (e.g. one left by the sync hub). */
function decode(raw) {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (c?.v === 'appsync' && Number.isSafeInteger(c.hw) && c.hw >= 0) return { hw: c.hw, after: typeof c.after === 'string' ? c.after : null }
  } catch {
    /* fall through */
  }
  return { hw: 0, after: null }
}

export function createAppSync({ url, apiKey, fetchImpl = fetch, timeoutMs = 30_000, retries = 3, sleep = wait, overlapMs = 5 * 60_000, pageSize = 500, log = console }) {
  if (!url || !apiKey) throw new Error('APPSYNC_URL and APPSYNC_API_KEY are both required.')
  let target
  try {
    target = new URL(url)
  } catch {
    throw new Error(BAD_URL) // the parser's own error carries the value
  }
  const local = target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname)
  if ((target.protocol !== 'https:' && !local) || target.username || target.password) throw new Error(BAD_URL)

  /** One query. Retries what may pass by itself; any GraphQL error fails the whole call. */
  async function query(text, variables) {
    let lastError
    for (let attempt = 0; attempt <= retries; attempt++) {
      let delay = Math.min(500 * 2 ** attempt, 8000)
      let again = true
      try {
        const res = await fetchImpl(target.href, {
          method: 'POST',
          redirect: 'error', // the key must never follow a redirect
          headers: { 'x-api-key': apiKey, accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ query: text, variables }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        const json = await res.json().catch(() => null)
        const errors = json?.errors ?? []
        if (res.status === 401 || res.status === 403 || errors.some((e) => /Unauthorized/i.test(e.errorType ?? ''))) {
          again = false
          throw new HubError(res.ok ? 401 : res.status, 'AppSync refused the API key (APPSYNC_API_KEY). It may be wrong or expired.')
        }
        if (res.ok && json?.data && errors.length === 0) return json.data
        const first = errors[0]
        const detail = first ? `: ${String(first.message).slice(0, 200)}` : ''
        again = res.status === 429 || res.status >= 500 || errors.some((e) => BUSY.test(e.errorType ?? '')) || (res.ok && errors.length === 0)
        const retryAfter = Number(res.headers.get('retry-after'))
        if (retryAfter > 0) delay = Math.min(retryAfter * 1000, 30_000)
        throw new HubError(res.status, `AppSync answered ${res.status}${detail}`)
      } catch (e) {
        lastError = e instanceof HubError ? e : new HubError(0, `Can't reach AppSync (${e?.name ?? 'error'}).`)
        if (!again) throw lastError
      }
      if (attempt < retries) await sleep(delay)
    }
    throw lastError
  }

  async function listAll(text, field, schoolId) {
    const out = []
    let nextToken = null
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = (await query(text, { schoolId, limit: pageSize, nextToken }))[field]
      out.push(...page.items)
      nextToken = page.nextToken
      if (!nextToken) return out
    }
    throw new HubError(0, `AppSync returned too many pages of ${field}.`)
  }

  async function learners(schoolId) {
    const rows = await listAll(STUDENTS, 'listStudents', schoolId)
    // Only the school's own IDs: the earlier learner-only upload used phone-local "LOC-" ids,
    // which would show those learners twice.
    return rows
      .filter((s) => s.studentId.startsWith(`${schoolId}-`) && s.name && s.classId)
      .map((s) => ({
        student_id: s.studentId,
        class_id: s.classId,
        admission_no: s.admissionNo || s.studentId.split('-').pop(),
        gender: s.gender ?? null,
        name: s.name,
        name_simulated: s.nameSimulated ?? false,
        status: s.status === 'WITHDRAWN' ? 'WITHDRAWN' : 'ACTIVE',
        consent: ['GRANTED', 'WITHDRAWN'].includes(s.consent) ? s.consent : 'UNKNOWN',
        version: s.version ?? 0, // written before versions existed: any later write wins
      }))
  }

  async function catalog(schoolId) {
    const classes = (await listAll(CLASSES, 'listClasses', schoolId)).map((c) => ({ class_id: c.classId, name: c.name, form: c.form, stream: c.stream ?? '' }))
    return { school: { school_id: schoolId }, classes, students: await learners(schoolId), directory_seq: 'appsync' }
  }

  async function directoryChanges(schoolId) {
    const rows = await learners(schoolId)
    return { school_id: schoolId, changes: rows.map((record) => ({ entity: 'student', op: 'upsert', record })), has_more: false, next_after: 'appsync' }
  }

  async function attendanceChanges(schoolId, rawCursor, limit) {
    const cursor = rawCursor ? decode(rawCursor) : { hw: 0, after: null }
    // mid-pull: carry on after the last row; a new pull: step back over the overlap window
    const from = cursor.hw - overlapMs
    const after = cursor.after ?? (from > 0 ? String(from) : null)
    const page = (await query(CHANGES, { schoolId, after, limit })).listAttendanceChanges
    let hw = cursor.hw
    const latest = new Map() // one row per learner-day, as the mirror's upsert needs
    for (const a of page.items) {
      hw = Math.max(hw, Date.parse(a.syncedAt) || 0)
      if (!['PRESENT', 'LATE', 'ABSENT'].includes(a.status)) {
        log.warn(`AppSync attendance ${schoolId}: skipped a record with an unknown status`)
        continue
      }
      const key = `${a.date}|${a.studentId}`
      if (latest.has(key) && Date.parse(latest.get(key).captured_at) >= Date.parse(a.capturedAt)) continue
      latest.set(key, {
        school_id: schoolId,
        student_id: a.studentId,
        class_id: a.classId,
        date: a.date,
        status: a.status,
        reason_code: a.reasonCode ?? null,
        capture_method: a.captureMethod ?? null,
        captured_at: a.capturedAt,
        synced_at: a.syncedAt,
        client_mutation_id: a.clientMutationId,
        capture_device_id: a.captureDeviceId ?? 'unknown',
        sync_attempt_count: a.syncAttemptCount ?? 0,
      })
    }
    const last = page.items.at(-1)
    const more = !!page.nextToken && !!last
    return {
      school_id: schoolId,
      records: [...latest.values()],
      has_more: more,
      next_cursor: hw > 0 ? encode({ v: 'appsync', hw, after: more ? last.changeKey : null }) : null,
    }
  }

  async function get(path) {
    const u = new URL(path, 'http://appsync.invalid')
    const m = /^\/internal\/v1\/schools\/([^/]+)\/(catalog|directory\/changes|attendance\/changes|sync-events)$/.exec(u.pathname)
    if (!m) throw new HubError(404, 'Not available from AppSync.')
    const schoolId = decodeURIComponent(m[1])
    if (m[2] === 'catalog') return catalog(schoolId)
    if (m[2] === 'directory/changes') return directoryChanges(schoolId)
    if (m[2] === 'attendance/changes') return attendanceChanges(schoolId, u.searchParams.get('cursor'), Number(u.searchParams.get('limit')) || pageSize)
    return { school_id: schoolId, events: [], has_more: false, next_after: 'appsync' }
  }

  return {
    name: 'AppSync',
    readOnly: true,
    newestCaptureWins: true,
    get,
    post: async () => {
      throw new HubError(405, 'Changes from the web are not available with AppSync yet.')
    },
  }
}

/** Null when neither variable is set; one without the other is a configuration mistake. */
export function appsyncFromEnv(env = process.env) {
  if (!env.APPSYNC_URL && !env.APPSYNC_API_KEY) return null
  return createAppSync({ url: env.APPSYNC_URL, apiKey: env.APPSYNC_API_KEY })
}
