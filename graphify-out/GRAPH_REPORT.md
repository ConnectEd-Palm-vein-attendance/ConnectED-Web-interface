# Graph Report - ConnectED-Web-interface  (2026-11-19)

## Corpus Check
- 126 files · ~63,861 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .example 1, .css 1)

## Summary
- 689 nodes · 1871 edges · 33 communities (29 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 33 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `06a24d1b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- synthetic.ts
- package.json
- api.ts
- session.tsx
- App.tsx
- compilerOptions
- compilerOptions
- index.mjs
- Accounts.tsx
- devDependencies
- MapExplorer.tsx
- network.ts
- build-geo.mjs
- tsconfig.json
- vite-env.d.ts
- dependencies
- scripts
- main.tsx
- school.mjs
- allowScripts
- test-accounts.local.md
- engine.test.mjs
- engine.mjs
- lib.mjs
- dates.mjs
- finding
- mirror.mjs
- InsightsPanel.tsx
- narrate.mjs
- server/learners.mjs
- hub.mjs
- rank.mjs
- pglite.mjs

## God Nodes (most connected - your core abstractions)
1. `useApi()` - 31 edges
2. `useSession()` - 31 edges
3. `pct()` - 25 edges
4. `can()` - 22 edges
5. `ctx()` - 21 edges
6. `DataTable()` - 20 edges
7. `generateDataset()` - 20 edges
8. `compilerOptions` - 19 edges
9. `fmtLong()` - 18 edges
10. `react` - 17 edges

## Surprising Connections (you probably didn't know these)
- `How it is put together` --references--> `AttendanceRecord`  [INFERRED]
  README.md → src/data/types.ts
- `learnerStates()` --calls--> `evaluate()`  [EXTRACTED]
  server/analytics/detectors/learners.mjs → src/data/rules.ts
- `learnerStates()` --calls--> `rate()`  [EXTRACTED]
  server/analytics/detectors/learners.mjs → src/data/rules.ts
- `weekdayEffect()` --indirect_call--> `weekday()`  [INFERRED]
  server/analytics/detectors/school.mjs → server/analytics/dates.mjs
- `analyseNetwork()` --indirect_call--> `narrate()`  [INFERRED]
  server/analytics/engine.mjs → server/analytics/narrate.mjs

## Import Cycles
- None detected.

## Communities (33 total, 4 thin omitted)

### Community 0 - "synthetic.ts"
Cohesion: 0.06
Nodes (57): ConnectEd · Attendance analytics (prototype), How it is put together, Pages, Prototype limits, SchoolCtx, Flag, addDays(), between() (+49 more)

### Community 1 - "package.json"
Cohesion: 0.12
Nodes (18): name, private, type, version, concurrently, eslint, @eslint/js, eslint-plugin-react-hooks (+10 more)

### Community 2 - "api.ts"
Cohesion: 0.14
Nodes (46): AccessDenied, allow(), allowClass(), countBy(), ctx(), ctxCache, dailySeries(), DayPoint (+38 more)

### Community 3 - "session.tsx"
Cohesion: 0.17
Nodes (17): Session, AbsenceRules, DEFAULT_RULES, FollowUp, RULE_LIMITS, sanitizeRules(), Severity, DEFS (+9 more)

### Community 4 - "App.tsx"
Cohesion: 0.09
Nodes (77): lucide-react, react-router-dom, recharts, queryClient, collator, Column, compare(), DataTable() (+69 more)

### Community 5 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 6 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 7 - "index.mjs"
Cohesion: 0.13
Nodes (18): ref_node_url, app, bad(), canManage(), clearSession(), cookieOf(), dist, forbidden() (+10 more)

### Community 8 - "Accounts.tsx"
Cohesion: 0.09
Nodes (43): react, Home(), RequireAuth(), src_assets_login_school, AccountEvent, ApiError, call(), canManage() (+35 more)

### Community 9 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, concurrently, @electric-sql/pglite, eslint, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh, globals (+7 more)

### Community 10 - "MapExplorer.tsx"
Cohesion: 0.10
Nodes (26): cobe, d3-geo, ref_geojson, DotMap(), MapPin, pointInside(), Props, resolve() (+18 more)

### Community 11 - "network.ts"
Cohesion: 0.09
Nodes (29): add(), AreaNode, AreaStats, AreaView, buildNetwork(), COUNTRY_ID, COUNTY_ADJUST, Figures (+21 more)

### Community 12 - "build-geo.mjs"
Cohesion: 0.10
Nodes (27): RFC-7946, ref_node_path, bad, bboxOf(), constituencies, contains(), counties, countyFC (+19 more)

### Community 15 - "dependencies"
Cohesion: 0.15
Nodes (13): dependencies, cobe, d3-geo, express, @fontsource-variable/plus-jakarta-sans, lucide-react, @neondatabase/serverless, react (+5 more)

### Community 16 - "scripts"
Cohesion: 0.20
Nodes (10): scripts, build, db:migrate, db:seed, dev, dev:all, lint, preview (+2 more)

### Community 17 - "main.tsx"
Cohesion: 0.40
Nodes (4): @fontsource-variable/plus-jakarta-sans, react-dom, App(), src_index

### Community 18 - "school.mjs"
Cohesion: 0.21
Nodes (20): weekStart(), genderLabel(), networkChange(), nf(), schoolOutlier(), classOutlier(), dayAnomaly(), fit() (+12 more)

### Community 21 - "engine.test.mjs"
Cohesion: 0.15
Nodes (14): express, ref_node_assert, ref_node_test, learnerStates(), analyseSchool(), narrate(), run(), HttpError (+6 more)

### Community 22 - "engine.mjs"
Cohesion: 0.19
Nodes (15): todayInNairobi(), insightRow(), LEARNER_DETECTORS, noteRun(), runAll(), runNetwork(), runSchool(), SCHOOL_DETECTORS (+7 more)

### Community 23 - "lib.mjs"
Cohesion: 0.15
Nodes (15): @neondatabase/serverless, ref_node_util, ws, school(), db, hashPassword(), migrate(), pool (+7 more)

### Community 24 - "dates.mjs"
Cohesion: 0.23
Nodes (16): loadCalendar(), makeCalendar(), addDays(), daysBetween(), eachDay(), fmtDate(), fmtDay(), fmtRange() (+8 more)

### Community 25 - "finding"
Cohesion: 0.22
Nodes (15): WEEKDAY_NAME, buildContext(), DEFAULT_CONFIG, finding(), deviceSilence(), hasLate(), missingRegisters(), perfectRegisters() (+7 more)

### Community 26 - "mirror.mjs"
Cohesion: 0.27
Nodes (13): applyAttendance(), applyBatches(), applyClasses(), FEEDS, getCheckpoint(), noteError(), setCheckpoint(), startSyncLoop() (+5 more)

### Community 27 - "InsightsPanel.tsx"
Cohesion: 0.23
Nodes (11): icon(), InsightsPanel(), LINK_AREA, SEV, Item, getInsights(), Insight, InsightFeed (+3 more)

### Community 28 - "narrate.mjs"
Cohesion: 0.24
Nodes (7): drivers(), pct(), pts(), REASON, share(), T, trust()

### Community 29 - "server/learners.mjs"
Cohesion: 0.33
Nodes (7): ref_node_crypto, EDITORS, READERS, registerLearnerRoutes(), mutate(), shape(), applyLearners()

### Community 30 - "hub.mjs"
Cohesion: 0.38
Nodes (4): createHub(), request(), HubError, hubFromEnv()

### Community 31 - "rank.mjs"
Cohesion: 0.40
Nodes (5): MOVEMENT, PRIORITY, rank(), score(), WEIGHT

### Community 32 - "pglite.mjs"
Cohesion: 0.50
Nodes (4): @electric-sql/pglite, ref_node_fs, testDb(), wrap()

## Knowledge Gaps
- **197 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+192 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 229 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `express` connect `engine.test.mjs` to `package.json`, `index.mjs`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Why does `react` connect `Accounts.tsx` to `package.json`, `session.tsx`, `App.tsx`, `MapExplorer.tsx`, `main.tsx`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Why does `devDependencies` connect `devDependencies` to `package.json`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _197 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `synthetic.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06327683615819209 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.11904761904761904 - nodes in this community are weakly interconnected._
- **Should `api.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14338575393154487 - nodes in this community are weakly interconnected._