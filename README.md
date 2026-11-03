# ConnectEd · Attendance analytics (prototype)

React web dashboard for the ConnectEd palm-vein attendance project. It runs on
**synthetic data only**. The schools are Angaza Center's 33 member schools (names from
[angazacenter.org/member-schools](https://www.angazacenter.org/member-schools/), town-level
map positions). The pilot is *Shikaadabu Secondary School* in Likoni, Mombasa, with 295
learners in six classes (Grade 10 East/West, Form 2 East/West, Form 3, Form 4) across
Terms 2–3 of 2026; the staff test accounts belong to it. Every learner, teacher and figure
at every school is invented. No real learner, staff or biometric data.

```bash
npm install
npm run accounts   # issue temporary passwords → test-accounts.local.md (git-ignored)
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

## Pages

| Page | Roles | Requirement |
|---|---|---|
| Network map (admin home) | admin (Angaza Center) | FR-08, NFR-01, NFR-04 |
| Early warning (staff home) | all | FR-07, FR-08, NFR-03 |
| School overview | head teacher, class teacher, admin | FR-08 |
| Classes / class register | head teacher, admin; class teacher sees own class | FR-08 |
| Learner profile | all (counsellor gets minimised fields) | FR-08, NFR-04 |
| Absence rules | head teacher, admin | FR-07 |
| Term reports + CSV export | head teacher, class teacher, admin | FR-08 |
| Capture & sync | admin | NFR-01, NFR-02, research latency metric |
| Identification tests | admin | MR-Model-Validation, NFR-05 |
| Enrolment & consent | admin | NFR-04, DR-Guardian-Consent-Gating |
| Audit log | head teacher (corrections, rule changes), admin (all, including sign-ins) | FR-10 |
| User accounts | admin | FR-09 |
| Your account (change password) | all | FR-09 |

The administrator works for Angaza Center across all schools. They pick a school on the
network map (or in the top-bar school picker), and every other page then shows that
school. School staff only ever see their own school; the API refuses other schools
(tenant check).

## Signing in (FR-09)

Every page needs a signed-in account; role and assigned class come from the account, not
from a picker. Nine test accounts cover the parties in FR-09 and the CSG role model: head
teacher (principal), one class teacher per class, counsellor and the Angaza Center
administrator. Staff use `@shikaadabu.example` addresses and the administrator
`@angaza.example`; `.example` addresses can never receive real mail.

- `npm run accounts` issues a fresh temporary password for everyone. Only salted
  PBKDF2 hashes go into `src/auth/accounts.generated.ts` (committed). The plain passwords
  go to `test-accounts.local.md`, which is git-ignored. Share it privately, never commit it.
- **First sign-in:** the temporary password works once. The person must choose their own
  (12+ characters not counting spaces, a letter and a number, nothing from their name or
  email address), like Cognito's `NEW_PASSWORD_REQUIRED` step.
- **Lockout:** 5 wrong passwords in a row lock the account for 15 minutes. Unknown emails
  get the same messages and the same lockout, so the sign-in page never reveals whether an
  email has an account. Wrong *current* passwords on *Your account* count too: the 5th
  locks the account and signs the person out.
- **Development only:** `npm run dev` shows *Reset test accounts in this browser* on the
  sign-in page. It clears chosen passwords and lockouts, so production builds leave it out;
  there, the administrator unlocks or resets accounts.
- **Session:** ends after 30 minutes without activity, after 8 hours, or when the tab closes.
- **Admin:** *User accounts* shows each account's status and lets the administrator unlock
  an account or reset it to the temporary password. *Forgot password* sends people there.
- **Audit:** sign-ins, failures, lockouts, password changes and resets go to the audit log.

`src/auth/auth.ts` is shaped like Amplify Auth so it can be swapped for the CSG Cognito user
pool without changing the screens. Until then, account status lives in each browser's
storage, so it is not shared between devices.

## How it is put together

- `src/data/schools.ts`: the schools in the network: the pilot plus Angaza's member schools,
  with town, coordinates (and how sure we are of them), class names for each country's
  system, and the settings the generator uses (day vs boarding absence, phone signal, palm
  go-live date or QR only, a faulty scanner).
- `src/data/synthetic.ts`: seeded generator, one dataset per school. Records follow the CSG `AttendanceRecord`
  core fields plus the *proposed* research extensions (`captured_at`, `synced_at`,
  `capture_method`, …) from `vault/CSG-Alignment/Schema-Extensions.md`. Those extensions
  are not approved CSG schema yet.
- `src/data/api.ts`: the only data entry point. It enforces role, assigned-class and
  field-minimisation checks the way CSG resolvers would. **To move to real data, replace
  this file's internals** (AppSync queries or curated-fact reads); pages stay unchanged.
- `src/data/rules.ts`: FR-07 rule-based flagging (configurable thresholds, no ML).
- `src/data/network.ts` + `network.worker.ts`: one summary per school for the map, built in
  a Web Worker (all 33 schools take a few seconds) so the page stays responsive. Map status
  thresholds (`NETWORK_THRESHOLDS`) are proposed and need product-owner approval.
- `src/data/store.ts`: builds a school's dataset on first use and keeps the last four.
- `src/index.css`: design tokens in Angaza Center's brand colours (the teal palette from
  angazacenter.org), stepped for WCAG AA contrast. Attendance states keep green / amber / red.
  Chart colours were checked for colour-blind separation in light and dark mode.

## Knowledge-base alignment

- **Consent gate:** no palm data exists before the 11 Sep 2026 biometric consent gate.
  Palm capture goes live on 14 Sep (Sprint 2); all of Term 2 and the first three weeks of
  Term 3 are QR or authorised manual only. Set `PALM_GO_LIVE` in `schools.ts` to `null`
  to generate the QR-only scenario (gate missed).
- **Counsellor:** sees only the current term's approved risk list (the term picker is
  locked). They can open a learner only while that learner is flagged, and never receive
  absence reasons, capture method, device, consent or palm-enrolment fields.
- **Leavers:** five learners transfer out in Term 3. Their templates are deactivated, not
  deleted (DR-Data-Retention-Policy), and they drop off registers and flags.
- **KPIs:** definitions on the Reports page are marked as proposed. The Attendance Tracker
  product owner approves formulas, filters and thresholds under CSG governance.
- **Traceability:** each page and data module starts with an `// Implements: <ID>` comment
  so the knowledge-base graph can link requirements to this code.

## Prototype limits

- Sign-in runs entirely in the browser (see above). It keeps each role to its own pages on
  synthetic data but is not protection for real learner data; that needs Cognito and
  server-side checks.
- Absence rules (one set per school), follow-up status (per school and term), term and
  theme are kept in the browser's `localStorage`. Rule and follow-up changes go to that
  school's audit log. In the real platform rules and follow-ups are shared server state,
  and rule changes need product-owner approval and an audit entry.
- If a page fails to render, an error screen offers to reset the saved view settings
  instead of leaving a blank page.
- The paper-register baseline and an NFR-05 accuracy target are not defined yet; the
  pages show where they go.
- Identification figures come from a synthetic trial set, not real scanners.
- All schools use the Kenyan term calendar and EAT timestamps, including those in Ghana,
  Sierra Leone, DR Congo, Rwanda and Uganda. Some member schools are QR only or joined a
  later palm enrolment wave (`palm` in their `schools.ts` entry).
- Member-school map pins are town level and several are estimates (the side panel says
  which). Check them with Angaza before showing the map outside the team.
- The map uses the public OpenStreetMap tile server, which is fine for light prototype use.
  A deployment needs a tile provider under contract.
