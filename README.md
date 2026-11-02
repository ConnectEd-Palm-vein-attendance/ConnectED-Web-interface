# ConnectEd · Attendance analytics (prototype)

React web dashboard for the ConnectEd palm-vein attendance project. It runs on
**synthetic data only**: a fictional school, *Mwangaza Primary*, with 265 learners in
Grades 1–6 across Terms 2–3 of 2026. No real learners, staff or biometric data.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

## Pages

| Page | Roles | Requirement |
|---|---|---|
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
