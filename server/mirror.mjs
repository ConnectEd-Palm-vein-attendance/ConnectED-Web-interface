/*
 * Pulls the sync hub's feeds into this database. Three feeds per school, each with its own
 * checkpoint:
 *
 *   directory  learners created/edited/withdrawn on phones or here   (versioned)
 *   attendance marks captured on phones                              (re-emitted when a newer capture wins)
 *   batches    outcome of each batch a phone delivered
 *
 * Rules that keep the mirror equal to the hub however often, and in whatever order, pulls run:
 *  - A page of rows and the checkpoint that covers it are written in ONE transaction, so a
 *    crash can't advance the checkpoint past rows that weren't stored.
 *  - Every upsert is guarded (higher `version` / newer `synced_at` wins), so re-applying a
 *    page, or two pulls overlapping, changes nothing.
 *  - Directory first, then attendance, so a mark never arrives for a learner we haven't seen.
 *  - A school's checkpoints belong to the source that wrote them (sync hub or AppSync). Another
 *    source is refused until the mirror is cleared: its versions and cursors mean something else.
 */
const PAGE = 500
const MAX_PAGES = 400 // per feed per run; the next run continues from the checkpoint

export async function getCheckpoint(db, schoolId, feed) {
  const r = await db.query('SELECT cursor FROM hub_checkpoints WHERE school_id = $1 AND feed = $2', [schoolId, feed])
  return r.rows[0]?.cursor ?? null
}
async function setCheckpoint(t, schoolId, feed, cursor) {
  await t.query(
    `INSERT INTO hub_checkpoints (school_id, feed, cursor, last_ok_at, last_error) VALUES ($1,$2,$3,now(),NULL)
     ON CONFLICT (school_id, feed) DO UPDATE SET cursor = EXCLUDED.cursor, last_ok_at = now(), last_error = NULL`,
    [schoolId, feed, cursor],
  )
}
async function noteError(db, schoolId, feed, message) {
  await db.query(
    `INSERT INTO hub_checkpoints (school_id, feed, last_error) VALUES ($1,$2,$3)
     ON CONFLICT (school_id, feed) DO UPDATE SET last_error = EXCLUDED.last_error`,
    [schoolId, feed, String(message).slice(0, 300)],
  )
}

/** Learners: newest version wins. `rows` may hold several versions of one learner; keep the highest. */
export async function applyLearners(t, schoolId, rows) {
  const best = new Map()
  for (const r of rows) {
    const cur = best.get(r.student_id)
    if (!cur || r.version > cur.version) best.set(r.student_id, r)
  }
  if (best.size === 0) return 0
  // att_daily splits by gender, so a corrected gender means re-summarising that learner's days
  const ids = [...best.keys()]
  const prior = new Map(
    (await t.query('SELECT student_id, gender, version FROM learners WHERE school_id = $1 AND student_id = ANY($2::text[])', [schoolId, ids])).rows.map((x) => [x.student_id, x]),
  )
  const regendered = [...best.values()]
    .filter((x) => {
      const p = prior.get(x.student_id)
      return p && x.version > p.version && (p.gender ?? null) !== (x.gender ?? null)
    })
    .map((x) => x.student_id)
  const r = await t.query(
    `INSERT INTO learners (student_id, school_id, class_id, admission_no, gender, name, name_simulated, status, consent, version)
     SELECT x.student_id, $1, x.class_id, x.admission_no, x.gender, x.name, COALESCE(x.name_simulated, false), x.status, x.consent, x.version
       FROM jsonb_to_recordset($2::jsonb) AS x(student_id text, class_id text, admission_no text, gender text, name text, name_simulated boolean, status text, consent text, version integer)
     ON CONFLICT (student_id) DO UPDATE SET
       class_id = EXCLUDED.class_id, admission_no = EXCLUDED.admission_no, gender = EXCLUDED.gender, name = EXCLUDED.name,
       status = EXCLUDED.status, consent = EXCLUDED.consent, version = EXCLUDED.version, updated_at = now()
     WHERE EXCLUDED.version > learners.version AND learners.school_id = EXCLUDED.school_id`,
    [schoolId, JSON.stringify([...best.values()])],
  )
  if (regendered.length)
    await t.query(
      `INSERT INTO att_dirty (school_id, date) SELECT DISTINCT $1, date FROM attendance_records WHERE school_id = $1 AND student_id = ANY($2::text[]) ON CONFLICT (school_id, date) DO UPDATE SET date = EXCLUDED.date`,
      [schoolId, regendered],
    )
  return r.rowCount
}

async function applyClasses(t, schoolId, classes) {
  if (classes.length === 0) return
  await t.query(
    `INSERT INTO hub_classes (class_id, school_id, name, form, stream)
     SELECT x.class_id, $1, x.name, x.form, COALESCE(x.stream, '')
       FROM jsonb_to_recordset($2::jsonb) AS x(class_id text, name text, form integer, stream text)
     ON CONFLICT (class_id) DO UPDATE SET name = EXCLUDED.name, form = EXCLUDED.form, stream = EXCLUDED.stream
     WHERE hub_classes.school_id = EXCLUDED.school_id`,
    [schoolId, JSON.stringify(classes)],
  )
}

/**
 * Attendance: one row per (school, date, learner). The row with the newer `synced_at` wins; with
 * `newestCapture` (AppSync, which itself keeps the latest mark) the one with the newer `captured_at`.
 */
export async function applyAttendance(t, schoolId, rows, { newestCapture = false } = {}) {
  if (rows.length === 0) return 0
  const newer = newestCapture ? 'captured_at' : 'synced_at'
  const r = await t.query(
    `INSERT INTO attendance_records (school_id, date, student_id, class_id, status, reason_code, capture_method, captured_at, synced_at, client_mutation_id, capture_device_id, sync_attempt_count)
     SELECT $1, x.date, x.student_id, x.class_id, x.status, x.reason_code, x.capture_method, x.captured_at, x.synced_at, x.client_mutation_id, x.capture_device_id, COALESCE(x.sync_attempt_count, 0)
       FROM jsonb_to_recordset($2::jsonb) AS x(date date, student_id text, class_id text, status text, reason_code text, capture_method text, captured_at timestamptz, synced_at timestamptz, client_mutation_id text, capture_device_id text, sync_attempt_count integer)
     ON CONFLICT (school_id, date, student_id) DO UPDATE SET
       class_id = EXCLUDED.class_id, status = EXCLUDED.status, reason_code = EXCLUDED.reason_code, capture_method = EXCLUDED.capture_method,
       captured_at = EXCLUDED.captured_at, synced_at = EXCLUDED.synced_at, client_mutation_id = EXCLUDED.client_mutation_id,
       capture_device_id = EXCLUDED.capture_device_id, sync_attempt_count = EXCLUDED.sync_attempt_count
     WHERE EXCLUDED.${newer} > attendance_records.${newer}`,
    [schoolId, JSON.stringify(rows)],
  )
  // Tell the analytics which days to re-summarise; same transaction, so it can't be missed.
  // DO UPDATE rather than DO NOTHING: it locks an already-dirty day, so a summary running now
  // waits for these marks instead of clearing the day without them.
  if (r.rowCount > 0)
    await t.query(
      `INSERT INTO att_dirty (school_id, date)
       SELECT DISTINCT $1, x.date FROM jsonb_to_recordset($2::jsonb) AS x(date date)
       ON CONFLICT (school_id, date) DO UPDATE SET date = EXCLUDED.date`,
      [schoolId, JSON.stringify(rows.map((x) => ({ date: x.date })))],
    )
  return r.rowCount
}

async function applyBatches(t, schoolId, events) {
  if (events.length === 0) return
  await t.query(
    `INSERT INTO sync_batches (school_id, hub_id, device_id, received_at, accepted, duplicates, stale, rejected, retried)
     SELECT $1, x.id, x.device_id, x.received_at, x.accepted, x.duplicates, x.stale, x.rejected, x.retried
       FROM jsonb_to_recordset($2::jsonb) AS x(id bigint, device_id text, received_at timestamptz, accepted integer, duplicates integer, stale integer, rejected integer, retried integer)
     ON CONFLICT (school_id, hub_id) DO NOTHING`,
    [schoolId, JSON.stringify(events)],
  )
}

const CATALOG_MS = 60 * 60_000
/** per hub client: when each school's class list was last read */
const catalogReadAt = new WeakMap()

/**
 * The change feed carries learners only, so the class list is re-read hourly, and at once when
 * a learner belongs to a class we don't know. A failure here never holds up attendance.
 */
async function refreshClasses(db, hub, web, hubId) {
  const read = catalogReadAt.get(hub) ?? new Map()
  catalogReadAt.set(hub, read)
  const unknown = await db.query(
    `SELECT 1 FROM learners l WHERE l.school_id = $1 AND NOT EXISTS (SELECT 1 FROM hub_classes c WHERE c.class_id = l.class_id) LIMIT 1`,
    [web],
  )
  if (!unknown.rows.length && Date.now() - (read.get(web) ?? 0) < CATALOG_MS) return
  try {
    const cat = await hub.get(`/internal/v1/schools/${hubId}/catalog`)
    await db.tx((t) => applyClasses(t, web, cat.classes))
    read.set(web, Date.now())
  } catch (e) {
    console.warn(`hub class list ${web}: ${e.message}`)
  }
}

async function syncDirectory(db, hub, web, hubId) {
  let cp = await getCheckpoint(db, web, 'directory')
  let n = 0
  if (cp === null) {
    // First run: take the snapshot. Its `directory_seq` was read before the snapshot, so changes
    // that landed in between are re-applied (harmlessly) by the feed below.
    const cat = await hub.get(`/internal/v1/schools/${hubId}/catalog`)
    n += await db.tx(async (t) => {
      await applyClasses(t, web, cat.classes)
      const c = await applyLearners(t, web, cat.students)
      await setCheckpoint(t, web, 'directory', cat.directory_seq)
      return c
    })
    cp = cat.directory_seq
  }
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await hub.get(`/internal/v1/schools/${hubId}/directory/changes?after=${encodeURIComponent(cp)}&limit=${PAGE}`)
    n += await db.tx(async (t) => {
      const c = await applyLearners(t, web, page.changes.map((x) => x.record))
      await setCheckpoint(t, web, 'directory', page.next_after)
      return c
    })
    cp = page.next_after
    if (!page.has_more) break
  }
  await refreshClasses(db, hub, web, hubId)
  return n
}

async function syncAttendance(db, hub, web, hubId) {
  let cp = await getCheckpoint(db, web, 'attendance')
  let n = 0
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await hub.get(`/internal/v1/schools/${hubId}/attendance/changes?limit=${PAGE}${cp ? `&cursor=${encodeURIComponent(cp)}` : ''}`)
    n += await db.tx(async (t) => {
      const c = await applyAttendance(t, web, page.records, { newestCapture: hub.newestCaptureWins })
      if (page.next_cursor) await setCheckpoint(t, web, 'attendance', page.next_cursor)
      return c
    })
    cp = page.next_cursor
    if (!page.has_more) break
  }
  return n
}

async function syncBatches(db, hub, web, hubId) {
  let cp = (await getCheckpoint(db, web, 'batches')) ?? '0'
  let n = 0
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await hub.get(`/internal/v1/schools/${hubId}/sync-events?after=${encodeURIComponent(cp)}&limit=${PAGE}`)
    await db.tx(async (t) => {
      await applyBatches(t, web, page.events)
      await setCheckpoint(t, web, 'batches', page.next_after)
    })
    n += page.events.length
    cp = page.next_after
    if (!page.has_more) break
  }
  return n
}

const FEEDS = [
  ['directory', syncDirectory],
  ['attendance', syncAttendance],
  ['batches', syncBatches],
]

/** Which source wrote a checkpoint. AppSync's cursors say so; any other is the sync hub's. */
export function cursorSource(cursor) {
  if (cursor === 'appsync') return 'AppSync'
  try {
    if (JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))?.v === 'appsync') return 'AppSync'
  } catch {
    /* not AppSync's */
  }
  return 'the sync hub'
}

/** The other source this school was mirrored from, if any. */
async function otherSource(db, schoolId, source) {
  const { rows } = await db.query('SELECT cursor FROM hub_checkpoints WHERE school_id = $1 AND cursor IS NOT NULL', [schoolId])
  return rows.map((r) => cursorSource(r.cursor)).find((s) => s !== source)
}

/** Pull every feed for one school. A failing feed is recorded and the others still run. */
export async function syncSchool(db, hub, school) {
  const out = { school_id: school.school_id, directory: 0, attendance: 0, batches: 0, errors: [] }
  const source = hub.name ?? 'the sync hub'
  const other = await otherSource(db, school.school_id, source)
  if (other) {
    const message = `This school was mirrored from ${other}. Clear its mirrored rows before pulling from ${source} (see the web README).`
    out.errors.push(`source: ${message}`)
    await noteError(db, school.school_id, 'directory', message).catch(() => {})
    return out
  }
  for (const [feed, fn] of FEEDS) {
    try {
      out[feed] = await fn(db, hub, school.school_id, school.hub_school_id)
    } catch (e) {
      out.errors.push(`${feed}: ${e.message}`)
      await noteError(db, school.school_id, feed, e.message).catch(() => {})
      if (feed === 'directory') break // attendance for learners we haven't seen would be confusing
    }
  }
  return out
}

let running = null
/** Pull every school linked to the hub. Overlapping calls share one run. */
export function syncAll(db, hub) {
  if (running) return running
  running = (async () => {
    const { rows } = await db.query('SELECT school_id, hub_school_id FROM schools WHERE hub_school_id IS NOT NULL ORDER BY school_id')
    const results = []
    for (const s of rows) results.push(await syncSchool(db, hub, s))
    return results
  })().finally(() => {
    running = null
  })
  return running
}

/** Background loop; each run starts only after the previous one finished. */
export function startSyncLoop(db, hub, { intervalMs = 60_000, log = console } = {}) {
  let stopped = false
  let timer
  const tick = async () => {
    try {
      const res = await syncAll(db, hub)
      for (const r of res) if (r.errors.length) log.warn(`hub sync ${r.school_id}: ${r.errors.join('; ')}`)
    } catch (e) {
      log.warn(`hub sync failed: ${e.message}`)
    }
    if (!stopped) {
      timer = setTimeout(tick, intervalMs)
      timer.unref?.()
    }
  }
  timer = setTimeout(tick, 1000)
  timer.unref?.()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
