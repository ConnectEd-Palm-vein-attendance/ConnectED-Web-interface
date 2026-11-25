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
