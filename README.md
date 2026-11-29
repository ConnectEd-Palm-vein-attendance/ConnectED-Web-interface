# ConnectEd · Attendance analytics (prototype)

React web dashboard for the ConnectEd palm-vein attendance project. It runs on
**synthetic data only**: a fictional school, *Mwangaza Primary*, with 265 learners in
Grades 1–6 across Terms 2–3 of 2026. No real learners, staff or biometric data.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

> Signed-in accounts, mirrored registers and analytics come from the API in `server/`
> (`npm run dev:all`, with `server/.env` filled in from `server/.env.example`). Until a school
> has synced a register, its pages show the synthetic demo data and say so.

## Pages

| Page | Roles | Requirement |
|---|---|---|
| Insights | head teacher, class teacher, administrators | FR-07, FR-08, NFR-03 |
| Early warning (home) | all | FR-07, FR-08, NFR-03 |
| School overview | head teacher, class teacher, admin | FR-08 |
| Classes / class register | head teacher, admin; class teacher sees own class | FR-08 |
| Learner profile | all (counsellor gets minimised fields) | FR-08, NFR-04 |
| Absence rules | head teacher, admin | FR-07 |
| Term reports + CSV export | head teacher, class teacher, admin | FR-08 |
| Capture & sync | admin | NFR-01, NFR-02, research latency metric |
| Identification tests | admin | MR-Model-Validation, NFR-05 |
| Enrolment & consent | admin | NFR-04, DR-Guardian-Consent-Gating |
| Audit log | head teacher (corrections, rule changes), admin (all) | FR-10 |

Use **View as** in the top bar to preview each role.

## Where the registers come from

The server pulls learners, classes and attendance into its own database (`server/mirror.mjs`) from
one source, chosen by environment variables in `server/.env`:

- **AWS AppSync** (the phone repo's `infra/appsync/template.yaml`): set `APPSYNC_URL` and
  `APPSYNC_API_KEY`. When set it is used instead of `HUB_*`; setting only one of the two stops the
  server at start. The key stays in the server process and is never sent to a browser; never put it in
  a `VITE_` variable.
- **The development sync hub**: `HUB_URL` and `HUB_SERVICE_KEY`.

`HUB_SYNC_SECONDS` (default 60) sets how often it pulls. A school is pulled when its
`schools.hub_school_id` names the school in the source (e.g. `SCH01`); the mapping is the same for
both.

In AppSync mode:

- Adding, editing, withdrawing and consent changes for learners are **not available from the web
  yet**; the server answers with an explanation and changes nothing.
- AppSync keeps no record of delivered batches, so batch counts on **Capture & sync** stay empty.
- Every pull lists all of a school's learners, and re-reads the last five minutes of attendance (the
  change index is eventually consistent). Re-reading changes nothing.

- Where two marks exist for a learner and day, the one **captured** later wins.
- Learner changes are **last-write-wins**: AppSync keeps no edit history and checks no version, so a
  later change (from a phone) replaces the name, class or admission number whatever was stored.
- **What was done on the sync hub is not carried over**: edits and withdrawals made from the web, consent,
  learners added on the web, and attendance that no phone still holds exist only in the hub and in a
  database mirrored from it. Seeding loads the bundled roster, so such learners show their seeded
  details (withdrawn ones as active) and web-added ones are missing.

### Switching a database from one source to the other

The server refuses to pull a school whose checkpoints were written by the other source ("This school
was mirrored from ..."), until its mirrored rows are cleared. Clearing removes the dashboard's copy of
that school's learners and registers; what the new source does not hold does not come back.

1. **Stop every server that still pulls from the old source into this database** (every deployment and
   every local `npm run server`, e.g. `fly secrets unset HUB_URL HUB_SERVICE_KEY` on a deployment, then
   stop it too). Let the new source receive its data first (seed AppSync; sync the phones).
2. **Back up the database**: create a Neon branch of it, or
   `pg_dump "<connection string>" -Fc -f web-before-switch.dump`.
3. In the web database run the block below, listing the schools being switched (web ids). It leaves
   accounts, `school_rules`, `rule_changes`, `school_calendar`, `insights`, `insight_status` and
   `insight_events` alone, and keeps a copy of the follow-ups.

```sql
BEGIN;
CREATE TABLE switch_insight_status_backup AS TABLE insight_status;
CREATE TEMP TABLE switching (school_id text) ON COMMIT DROP;
INSERT INTO switching VALUES ('SCH-0001'), ('SCH-0002'), ('SCH-0003'), ('SCH-0004'), ('SCH-0005');
DELETE FROM learner_state      WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM att_daily          WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM att_dirty          WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM attendance_records WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM sync_batches       WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM learners           WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM hub_classes        WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM hub_checkpoints    WHERE school_id IN (SELECT school_id FROM switching);
DELETE FROM analytics_runs;
COMMIT;
```

4. Start the server with the new source's variables. Wait until the pull has finished and the Insights
   page shows the data again.
5. The analytics end a follow-up when its finding disappears, which can happen while the data is
   refilling. Put those back (a follow-up whose finding really is gone is removed again), then drop the
   copy:

```sql
INSERT INTO insight_status SELECT * FROM switch_insight_status_backup ON CONFLICT (key) DO NOTHING;
DROP TABLE switch_insight_status_backup;
```

## Insights

Rule-based statistics over synced registers. There is **no machine learning or language
model**, and nothing is sent to an outside service.

- **Findings** (`server/analytics/detectors/`): changes in attendance, learners who need
  follow-up, and problems with the data itself. Each has a chart, a suggested action, how it
  was worked out, and a follow-up shared across the school.
- **Ask the registers** (`server/analytics/explore.mjs`): set questions with a class, a
  period and what-if sliders. The chosen question and settings are in the URL.
- **Access:** counsellors are refused. A class teacher sees their own class only; a school-wide
  check that involves their class is cut down to their part and is read-only (`teacherScope.mjs`).
- The analytics run after each sync and at least every 30 minutes (`engine.mjs`).

`npm run test:server` runs the tests on an in-memory database. `npm run db:demo` writes
simulated registers with planted patterns to the configured database, and
`npm run db:demo -- --clear` removes them. Passing tests show the rules behave as written,
not that they are accurate for a real school.

## How it is put together

- `src/data/synthetic.ts`: seeded generator. Records follow the CSG `AttendanceRecord`
  core fields plus the *proposed* research extensions (`captured_at`, `synced_at`,
  `capture_method`, …) from `vault/CSG-Alignment/Schema-Extensions.md`. Those extensions
  are not approved CSG schema yet.
- `src/data/api.ts`: the only data entry point. It enforces role, assigned-class and
  field-minimisation checks the way CSG resolvers would. **To move to real data, replace
  this file's internals** (AppSync queries or curated-fact reads); pages stay unchanged.
- `src/data/rules.ts`: FR-07 rule-based flagging (configurable thresholds, no ML).
- `src/index.css`: design tokens taken from the Android app theme (`Theme.kt` / DESIGN.md).
  Chart colours were checked for colour-blind separation in light and dark mode.

## Prototype limits

- Absence rules, follow-up status, role and theme are kept in the browser's
  `localStorage`. In the real platform rules and follow-ups are shared server state, and
  rule changes need product-owner approval and an audit entry.
- The paper-register baseline and an NFR-05 accuracy target are not defined yet; the
  pages show where they go.
- Identification figures come from a synthetic trial set, not real scanners.
