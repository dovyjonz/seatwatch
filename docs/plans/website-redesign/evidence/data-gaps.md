# Data gaps: redesign mockups vs the static read model

Evidence for the website-redesign spec. Sources: mockups `SysHome`, `SysCourse`,
`SysCourses`, `SysPhoneHome`, `SysPhoneCourse`, `SysEvents` (`.dc.html`, treated as
data); builder `src/seatwatch/website/static_manifest.py` + `data.py`; reader
`frontend/src/manifestData.mjs`. Sizes measured from the local build in
`output/production-site/data` (generated 2026-08-01, pre-v3 minified keys, so treat as
an order of magnitude, not exact v3 bytes).

## What the read model holds today (code, not the doc)

- **Summary** (`static_manifest.py:857-867`): `semester`, `lastReportTime`,
  `snapshotCount`, `currentSnapshot` {id, observedAt, overallFill}, `milestones`
  (label, time, color), and per course (`:833-845`): code, department, title,
  `instructors[]`, averageFill, isFilled, sectionCount, fullSectionCount,
  `availability`. **No per-section rows, no enrollment/capacity totals, no events.**
- **Department blob** (`:811-819`, `_normalise_course` `:397-526`): `timestamps[]`;
  per course: current `sections` {sectionId, type, instructor, currentEnrollment,
  currentCapacity, currentFill}, `averageHistory` (fill runs), `sectionHistory`
  (fill, enrollment, capacity runs; `:272-299`), `events`.
- **Events** (`data.py:177-272`): `course_added/removed`, `section_added/removed`,
  `capacity_changed` (old/new), `instructor_changed` (old/new, TBA). Seat
  taken/dropped is not an event; it is in the histories.
- **History window**: only snapshots within milestones ±24 h
  (`data.py:18`, `:39-90`). Anything outside (e.g. the Drop/Close weeks are inside;
  days between P3 and Drop are not) has no history.
- **Doc drift**: `docs/architecture.md:191-193` says the summary has "aggregates and
  recent-event previews" and departments hold "retired entities"; grep finds none of
  these in `static_manifest.py` or `frontend/src`. Either the doc is ahead of the
  code or they were removed. The spec must not assume they exist.

## Element table

Verdicts: (a) in blob today, (b) derivable in browser, (c) new Python read-model
field/blob, (d) not in stored data.

| Element (page/section) | Data needed | Today | Verdict |
|---|---|---|---|
| Header: semester, "13:30 Wed 17 Dec" | semester, last observation | summary `semester`, `currentSnapshot.observedAt` (`:860-863`) | (a) |
| Slot strip labels/times (09:00 Y4+ P1 … Thu Y1 P2) | priority slots with P-round + year label | `milestones` (`:864`) has label+time+color but **not** the priority round (P1/P2/P3) or kind (slot vs Drop/Close) | (c) S: add `round` and `kind` to each milestone (from `settings.toml` priorities key); trivial bytes |
| Slot strip status "0 full", "60 full", "open, 146 full" | count of full sections at each slot's start (or end) | not stored; needs section history across all depts | (c) S: per milestone `fullSectionsAt` int, computed in builder from section histories (already folded); ~20 B x 12 |
| Slot strip "in 1 h 30" | now vs next milestone | client clock + milestones | (b) free |
| Overview KPIs: seats left, % taken | sum enrollment / capacity over current sections | summary has only per-course averageFill (mean of section fills, not seat-weighted); `overallFill` exists (`:232`) but seats left needs sums | (c) S: summary `totals` {enrolled, capacity, sections, fullSections}; ~80 B. (b) alternative needs all dept blobs |
| KPI "sections full of N" | full/total sections | per-course fullSectionCount + sectionCount (`:839-842`) | (b) sum over summary courses, free |
| KPI deltas "+X in Y2 slot" | totals at the current slot's start | not stored | (c) S: `totalsAt` per milestone (enrolled, capacity, full); ~60 B x 12 |
| "Seats taken by slot" all-courses step graph | semester-wide enrolled + capacity series over time | no semester-level history; per-course `averageHistory` is a fill mean, not seats | (b) possible only by fetching **all** department blobs (spring-2026: 44 fetches, ~1.37 MB; fall-2025: 41, ~1.1 MB) and summing section histories. Too heavy for the landing page -> (c) M: summary `semesterHistory` runs `[tIdx, enrolled, capacity]` on a shared timestamp table. Runs change on nearly every snapshot during slots: ~150-400 points x ~20 B = 3-8 KB |
| Same graph: x axis "equal width per slot, first minutes stretched (+5m, +30m)" | milestone times | milestones | (b) presentation only |
| Same graph: previous-term comparison line | the previous same-season term's semester series aligned by slot | `comparison.ts:28-60` loads another term's manifest + dept blobs per course; no semester-level series | (c): falls out of the new `semesterHistory` in that term's summary (1 extra summary fetch, ~100 KB); alignment via `historicalComparison.mjs:531-626` (`getHistoricalMilestoneAlignment`, `createHistoricalCoordinateMapper`) |
| Same graph: event markers (dashed section changes, "gap", "cap", "high", "now" notes) | semester-level structural events with time and seat delta | events live only in dept blobs | (c) M: summary `recentEvents` list (see "Section changes today") reused as markers |
| "Slots so far" table: first 5 min vs rest, filled | per slot: seats taken in [t, t+5m), in [t+5m, next slot), sections that became full | computable from section histories; nothing stored | (c) S-M: per milestone `{takenFirst5m, takenRest, filled}` computed in builder; ~40 B x 12. Caveat: 5-minute resolution depends on poll cadence at the slot (scheduler "fastest around milestones"); if first post-slot snapshot lands >5 min later, the split is (d) for that slot. Needs `observedAt` granularity check per term |
| "Section changes today": removed / added / new professor / reopened | today's events with course, section, kind, seat delta | added/removed/cap/instructor exist per dept (`data.py:177-272`); **"reopened"** (full -> has seats) is not an event | (c) M: summary `recentEvents` (last 24 h or "today" in Asia/Almaty), capped e.g. 100 x ~70 B = 7 KB. "Reopened" derived in builder from section enrollment/capacity runs crossing fill<1 |
| SysEvents catalogue cases: reopen x3 / +4 today, "raised while full", "cut below enrolled, over by 3", "raised then cut back same day", "moved 2L -> 9L", "replaces 2L, cap +6", "type changed 3L -> 3Lb", assigned / replaced / now TBA | per-section derived classifications | raw primitives exist (cap, add/remove, instructor events + enrollment runs). Type change: section identity is `section_code` so `3L`->`3Lb` arrives as remove+add | (b) in dept blob for the course page (pairing remove+add at same timestamp, cap vs enrollment); (c) for Overview (same logic in Python for `recentEvents`). "Moved/replaced/type changed" are heuristics on simultaneous remove+add; (d) as fact (registrar does not say a section moved) |
| Department tiles: % taken (since 08:00) | per dept enrolled/capacity now and at 08:00 today | none per dept; 08:00 baseline needs history | (c) S: summary `departments{code:{enrolled,capacity,sections,full,at0800,atSlotStart}}`; 45 depts x ~80 B = 3.6 KB |
| Dept tile sparkline | per-dept short series today | none | (c) M: 12-24 sampled points per dept (hourly or per slot) ~45 x 24 x 4 B = 4-5 KB. Full runs per dept would be ~45 x 5 KB, too big |
| Dept tile "full/n", "gain since slot start" | full sections, seats gained since current slot | full via summary per course (b); gain needs `atSlotStart` | (b) / (c) S (same object as above) |
| Dept sorts A-Z / Fill / Since 13:00 | the above fields | | (b) once fields exist |
| Watching table (Overview, phone) | user's watched courses with sections, seats left, % (08:00-13:30), Y2-slot gain, status | `bookmarks.ts:1-20` (localStorage key `courseBookmarks`, `state.ts:32`, course codes only, per browser); Mini App: `miniapp.ts`, `miniappApi.mjs:4-67` calling bot `GET/POST /miniapp/watches`, `DELETE /miniapp/watches/{id}` (`subscriptions/miniapp.py:97-101`), auth via Telegram `initData`, only inside Telegram, only when `website.miniapp_api_url` is set. Watches are course or course+section | Membership: (a) localStorage on the web, Mini App API in Telegram. "Alerts go to Telegram" is true only for bot watches; the static site cannot read bot watches outside Telegram (no identity), (d) for anonymous web. Row values: course-level left/% from summary (b); per-section strips and gains need the course's dept blob (b, 1 fetch per distinct dept, typically 2-5 x 20-150 KB) or (c) summary per-section rows |
| Course page: header, title, department, status | course row | summary course + dept blob | (a) |
| Course page: section seat strips grouped by type (Lec/Sem/Lab/Rec/Tut) | current sections with type, enrollment, capacity | dept blob `sections` (`:376-392`); type letters L/S/Lb/R/T etc. | (a); type -> label map is frontend |
| Course page: "Seats taken by slot" per course with capacity line and section-change dashes | course enrolled/capacity series | `sectionHistory` runs carry enrollment+capacity; `averageHistory` is fill only | (b) sum section runs on the dept `timestamps` table; free once blob loaded |
| Course page: per-section heatmap ("seats left when each slot opened", "Pick your slot") | section enrollment/capacity at each milestone time | sectionHistory runs | (b) lookup run at each milestone; free |
| Heatmap cell markers: new professor, seats added, seats cut | events by section and time | dept `events` | (a) |
| Section row "New 10:42, was A. Karimova, +31 since" | instructor_changed event + enrollment delta since | events + history | (b) |
| Removed section row "Removed 08:44, -24, Gone" | section_removed + last capacity | events + history (section removed; history keeps last run) | (b). "Retired entities" claimed in the doc are not in the blob; last state comes from history |
| Professors block: "Fall 2025: full by", Name / Sections / Left | instructors this term; per-professor sections and seats; past-term time when that professor's sections filled | current: dept sections `instructor`; past: `comparison.ts` loads past term manifests + dept blobs; `historicalComparison.mjs:237,374,456` (`getInstructorAtSnapshot`, `buildProfessorAverageChartPoints`, `courseHasProfessor`) | (b): 1 past-term pointer+manifest+summary (~100-125 KB) + 1 dept blob (<150 KB) per compared term. "Full by" = first time all that professor's sections hit fill>=1, computable |
| Past terms comparison: how many | published terms with data | `settings.toml` has Spring 2027 (no data yet), Fall 2026, Summer 2026, Spring 2026, Fall 2025, Summer 2025. Local DBs also exist for Spring/Fall 2024, Spring 2025 but those terms are not in settings, so not published | (a): 2 same-season peers at most today (Spring: Spring 2026 only for Spring 2027; Fall: Fall 2025 for Fall 2026). Older DBs would need settings entries + republish |
| All courses page: KPI row, dept chips with % | totals, per dept | see KPI/dept rows | (c) S (same summary fields) |
| All courses table: code, title, "Sections, by type" strips, professors, left, gain, status, watch | per-section current enrollment/capacity/type for **every** course; per-course gain since slot | summary has only counts + instructors; per-section data only in dept blobs | (b) = all dept blobs (~1.1-1.4 MB, 41-44 fetches) -> too heavy. (c) M: add compact current sections to summary course rows: `s:[[code,typeIdx,enrolled,capacity],...]` ~15 B/section. Spring 2026 ~2,000-2,500 sections -> +30-40 KB. **Breaks the 100 KB summary target** given current ~125 KB (see risks). Better: separate `catalog` blob (current sections only, ~40-60 KB) fetched by Courses page |
| All courses: "Left", sort by left | seats left per course | availability (`:843`, shape from `calculate_availability`) and fill; no raw enrolled/capacity sums | (c) S: add `enrolled`, `capacity` per course row (~20 B x ~800 = 16 KB) or derive from the catalog blob |
| All courses: gain since slot (`hG`) and sparkline column (`hSpark`) | per-course seats at slot start + short series | none outside dept blobs | (c) M: `atSlotStart` int per course (~6 KB) for gain; per-course sparkline in summary would be ~800 x 12 x 3 B = 30 KB, put it in the catalog blob or drop it |
| All courses: filter "With seats", count, "more" paging | availability | summary | (a)/(b) |
| Professors page | instructor index: name -> courses/sections/seats this term (+ past terms) | **no artboard exists**; only nav item. Stored: instructor text per section in SQLite and dept blobs; summary course `instructors[]` (cleaned/deduped via `instructor_identity`, `clean_instructor_text`); normalisation in `data/instructor_normalization.py` (currently modified in the working copy) | (b) for a name -> course list index: invert summary `instructors[]`, free. Per-professor seats need all dept blobs or the catalog blob (c). Cross-term identity relies on name normalisation (`historicalComparison.mjs:23`), no stable person id: (d) |
| Search "Course, title or professor" | code, title, instructors | summary course rows; `courseSearch.mjs` | (a) |
| Phone home/course | subset of the above | same | same verdicts |

## Routes and generated pages

Today (`website/templates.py:84,147-192,232`; `frontend/src/courseRoutes.mjs:26`;
`workers/site/src/handler.ts:55-70`):
- `/` (latest semester), `/semesters/<slug>/` (semester page; also legacy
  `/<sem>.html` + `.json` in the local build output).
- `/courses/<sem-slug>/<course-slug>/` generated per course (share pages with OG
  tags; course modal on the semester page).
- Data: `/data/<sem-slug>/manifest.json` (pointer), `/data/<sem-slug>/manifests/<id>.json`,
  `/data/blobs/<sha>.json`, `/data/previews/{course,semester}/<hash>.json`.
- Worker code only on `/preview/course/<sem>/<course>/…` and
  `/preview/semester/<sem>/<hash>.png`; root image `/previews/root.png`.

Implied by the design (main nav Overview, Courses, Professors, Watching):
- Overview = `/semesters/<slug>/` (or `/`).
- Courses = new `/semesters/<slug>/courses/` (or hash/query view on the semester
  page; a static page per semester is cheapest).
- Course page = keep `/courses/<sem>/<course>/` as a full page instead of a modal.
- Professors = new `/semesters/<slug>/professors/` and possibly
  `/professors/<sem>/<name-slug>/` (needs a slug rule for names and a policy for TBA).
- Watching = client-only view (`/watching/` or a section on Overview); no
  shareable server state.
- Department filter (Courses / PHIL breadcrumb) implies `/semesters/<slug>/courses/?d=PHIL`
  or `/courses/<sem>/d/<dept>/`.

## Size-target risk

- Measured (old-format local build): summary 126 KB (Fall 2025), 126 KB (Spring
  2026): **already over the 100 KB target** in that build; largest dept blob 150.1 KB
  (Spring 2026 MATH), right at the 150 KB limit. Small terms (summer) are 12-15 KB.
  Re-measure with a fresh v3 build (`make site-generate`) before deciding.
- Safe additions to summary (all S): milestone `round/kind/fullSectionsAt/totalsAt`,
  `totals`, per-dept object, `recentEvents` capped: ~15-20 KB together.
- Semester-level `semesterHistory`: 3-8 KB, acceptable.
- Per-section current rows or per-course sparklines in the summary: +30-70 KB, not
  acceptable. Put them in a new `catalog` blob (one per semester, own target, e.g.
  <80 KB) referenced from the manifest, loaded by Courses/Professors pages only.
- Dept blobs barely change; MATH-sized departments have no headroom, so any new
  per-section field there (e.g. precomputed reopen classification) must be tiny or
  stay client-side.

## Tests covering the read model

- Python: `tests/test_static_manifest.py`, `tests/test_website_data_pipeline.py`,
  `tests/test_website_data_compaction.py` (28 tests across these three),
  `tests/test_website_service.py`, `tests/test_website_checksums.py`,
  `tests/test_website_templates.py`, `tests/test_website_share*.py`,
  `tests/test_website_preview.py`, `tests/test_website_availability.py`,
  `tests/test_website_catalog.py`, `tests/test_subscription_miniapp.py` (Mini App API).
- Frontend: `frontend/test/manifestData.test.mjs`, `historicalComparison.test.mjs`,
  `chartMapping.test.mjs`, `courseRoutes.test.mjs`, `courseSearch.test.mjs`,
  `miniappApi.test.mjs`, `safeStorage.test.mjs`, `urlSlugs.test.mjs`,
  `browser-smoke.spec.mjs`; Worker: `workers/site/test/`.
- New fields need matching validators on both sides
  (`_validate_summary_v3` `static_manifest.py:568`, `validateV3Summary`
  `manifestData.mjs:200`) and a schema-version bump.

## Ranked read-model changes

1. **S** Milestones: add `round` (P1/P2/P3) and `kind` (slot/deadline) from
   `settings.toml`. Unblocks the slot strip and graph axis.
2. **S** Summary `totals` + per-milestone `totalsAt`/`fullSectionsAt`: KPIs, deltas,
   slot strip counts.
3. **S** Summary per-department object (enrolled, capacity, sections, full,
   at08:00, atSlotStart) + per-course `enrolled`, `capacity`, `atSlotStart`: dept
   tiles, Left/gain columns.
4. **M** Summary `semesterHistory` (enrolled/capacity runs): Overview graph and the
   previous-term line (via that term's summary).
5. **M** Summary `recentEvents` (today, capped) including derived `reopened`:
   "Section changes today" and graph markers. Python mirror of the SysEvents
   classification rules; fix or reconcile `docs/architecture.md:191-193`.
6. **S-M** Per-milestone "first 5 min / rest / filled": check snapshot cadence first.
7. **M** New per-semester `catalog` blob (current sections per course, optional
   sparklines): All courses strips, Professors page, Watching rows without loading
   dept blobs. Needs manifest reference + size target.
8. **L** Professors page with cross-term identity: no artboard, name-normalised only;
   decide scope before building.
9. **L (product)** Unified "Watching" across web and Telegram: needs identity the
   static site does not have; keep localStorage + Mini App API as two sources.
