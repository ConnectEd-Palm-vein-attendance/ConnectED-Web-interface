# Graph Report - ConnectED-Web-interface  (2026-11-19)

## Corpus Check
- 106 files · ~49,729 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .example 1, .css 1)

## Summary
- 555 nodes · 1489 edges · 21 communities (16 shown, 5 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.86)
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
- ui.tsx
- compilerOptions
- compilerOptions
- index.mjs
- App.tsx
- devDependencies
- MapExplorer.tsx
- network.ts
- build-geo.mjs
- tsconfig.json
- vite-env.d.ts
- dependencies
- scripts
- main.tsx
- vite
- allowScripts
- test-accounts.local.md

## God Nodes (most connected - your core abstractions)
1. `useApi()` - 31 edges
2. `useSession()` - 31 edges
3. `pct()` - 25 edges
4. `ctx()` - 21 edges
5. `DataTable()` - 20 edges
6. `can()` - 20 edges
7. `generateDataset()` - 20 edges
8. `compilerOptions` - 19 edges
9. `react` - 17 edges
10. `compilerOptions` - 17 edges

## Surprising Connections (you probably didn't know these)
- `How it is put together` --references--> `AttendanceRecord`  [INFERRED]
  README.md → src/data/types.ts
- `Learner()` --indirect_call--> `weekOf()`  [INFERRED]
  src/pages/Learner.tsx → src/data/api.ts
- `MapExplorer()` --indirect_call--> `loadCounties()`  [INFERRED]
  src/pages/MapExplorer.tsx → src/data/geo.ts
- `MapExplorer()` --indirect_call--> `webglSupported()`  [INFERRED]
  src/pages/MapExplorer.tsx → src/lib/globeSupport.ts
- `RequireAuth()` --calls--> `useAuth()`  [EXTRACTED]
  src/App.tsx → src/state/auth.tsx

## Import Cycles
- None detected.

## Communities (21 total, 5 thin omitted)

### Community 0 - "synthetic.ts"
Cohesion: 0.06
Nodes (57): ConnectEd · Attendance analytics (prototype), How it is put together, Pages, Prototype limits, SchoolCtx, Flag, onTheMap, addDays() (+49 more)

### Community 1 - "package.json"
Cohesion: 0.13
Nodes (17): name, private, type, version, concurrently, eslint, @eslint/js, eslint-plugin-react-hooks (+9 more)

### Community 2 - "api.ts"
Cohesion: 0.14
Nodes (46): AccessDenied, allow(), allowClass(), countBy(), ctx(), ctxCache, dailySeries(), DayPoint (+38 more)

### Community 3 - "session.tsx"
Cohesion: 0.17
Nodes (17): Session, AbsenceRules, DEFAULT_RULES, FollowUp, RULE_LIMITS, sanitizeRules(), Severity, DEFS (+9 more)

### Community 4 - "ui.tsx"
Cohesion: 0.09
Nodes (79): lucide-react, react-router-dom, recharts, collator, Column, compare(), DataTable(), isNum() (+71 more)

### Community 5 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 6 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 7 - "index.mjs"
Cohesion: 0.05
Nodes (56): @neondatabase/serverless, ref_node_crypto, ref_node_fs, ref_node_url, ref_node_util, ws, createHub(), request() (+48 more)

### Community 8 - "App.tsx"
Cohesion: 0.09
Nodes (46): react, Home(), queryClient, RequireAuth(), src_assets_login_school, AccountEvent, ApiError, call() (+38 more)

### Community 9 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, concurrently, eslint, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh, globals, @types/d3-geo (+6 more)

### Community 10 - "MapExplorer.tsx"
Cohesion: 0.10
Nodes (25): cobe, d3-geo, ref_geojson, DotMap(), MapPin, pointInside(), Props, resolve() (+17 more)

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

## Knowledge Gaps
- **182 isolated node(s):** `name`, `private`, `version`, `type`, `dev` (+177 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 204 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `App.tsx` to `package.json`, `session.tsx`, `ui.tsx`, `MapExplorer.tsx`, `main.tsx`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Why does `d3-geo` connect `MapExplorer.tsx` to `package.json`, `build-geo.mjs`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Why does `devDependencies` connect `devDependencies` to `package.json`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **What connects `name`, `private`, `version` to the rest of the system?**
  _182 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `synthetic.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06120218579234973 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.1286549707602339 - nodes in this community are weakly interconnected._
- **Should `api.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14338575393154487 - nodes in this community are weakly interconnected._