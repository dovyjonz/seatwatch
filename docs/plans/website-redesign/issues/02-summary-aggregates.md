# 02: Summary v2: totals, per-slot values, departments, semester history, slot recap

Status: resolved
Blocked by: none
Size: subtle
Touches: `src/seatwatch/website/aggregates.py` (new), `src/seatwatch/website/static_manifest.py`, `src/seatwatch/website/config.py` (milestone round/group/kind), `src/seatwatch/website/checksums.py` (semester hash), `frontend/src/manifestData.mjs`, `tests/test_website_aggregates.py` (new), `tests/test_static_manifest.py`, `tests/test_website_checksums.py`, `tests/conftest.py`, `frontend/test/manifestData.test.mjs`, `scripts/site_sizes.py` (new), `tests/test_site_sizes.py` (new), `Makefile` (`site-sizes` target); hot: static_manifest.py, manifestData.mjs, Makefile; reserved: `SUMMARY_SCHEMA_VERSION = 2`
Milestone: A

## Work

Add the summary fields in spec §5.1. Compute them in `aggregates.py` from the folded
section histories `static_manifest.py` already builds (see `_normalise_course`
~397–526 and the section runs in `data.py:89-124`). Do not query SQLite again per
field. Every "now" is `asOf`, the latest snapshot, never the wall clock (Decision 20).

- **Top level**: `asOf`, `openSlotIndex`, `termEnd` and `sectionTypeNames` (from
  `availability.SECTION_TYPE_NAMES`), per §3 and §5.1.
- **Milestones**: derive `round` and `group` generically from the `settings.toml`
  priorities key and label. The key is the round number (`"1"` → `P1`, `"4"` → `P4`);
  the label is the group with a leading `_` stripped (`Y4+`, `Y3+`, `ALL`, `Cap+`).
  Deadlines get `kind: "deadline"` and null round and group. Test with a Spring
  2027-shaped config, a Summer 2026-shaped one (`Y3+`, `Y1+`, round 4 `_Cap+`) and
  one with no deadlines (term end = last slot + 7 days, §3). `validateMilestones`
  (`manifestData.mjs:96-103`) requires every field to be text today: let it accept the
  new fields' types. Keep `color` for now; ticket 11 stops `card.ts` reading it, and
  ticket 12 removes it.
- **Aggregates**: `totals`, `totalsAt`, `fullSectionsAt`, `semesterHistory`,
  `slotRecap` (with the §5.1 null rule for `takenFirst5m`), `dayWindow`, `departments`
  (24-point `spark`), and the per-course `enrolled`, `capacity`, `left`,
  `limitingType`, `atSlotStart` and `fullBy`. Use §3 for every definition (open slot,
  day window, limiting type via `availability.py`, seat sums, Full by).
- **History coverage**: history is one window from the first milestone − 24 h to the
  last milestone + 24 h (`data.py:39-71`). Values "at" a time use the last snapshot at
  or before it. If there is none, they are null.
- **Semester hash**: `checksums.compute_semester_hash` gains the summary, department,
  manifest and course-index schema versions (§5.1), so a version bump forces
  regeneration.
- **Version**: bump `SUMMARY_SCHEMA_VERSION` to 2. Update `_validate_summary_v3`
  (`static_manifest.py:568`) and `validateV3Summary` (`manifestData.mjs:200`) to
  require the new fields and reject version 1, with no fallback.
- **Measure** (if local `data/` exists): the snapshot cadence around each slot start
  for Spring 2026 and Fall 2025 (seconds from the slot start to the first and second
  snapshots after it), and the summary size before and after (`make site-generate`).
  Record both in Comments.
- **`make site-sizes`** (Acceptance 17): `scripts/site_sizes.py`, run with `uv run`.
  It reads a generated site (default `frontend/public`, `--site` to override), follows
  each published semester's pointer → manifest → summary, department and course-index
  blobs, and prints one compact table: semester, summary KB, largest department (code
  and KB), course index KB, each marked over budget or not. Budgets are the §5.4
  numbers, defined once as constants in the script. A blob kind the manifest doesn't
  reference yet (the course index before ticket 04) shows `—`, not an error. Exit 1 if
  anything is over budget. Use the existing manifest readers in `static_manifest.py`
  where they fit rather than re-parsing. `tests/test_site_sizes.py` builds a tiny
  site in a temp dir and checks the table and the exit code on one over-budget blob.
  Add it to `make help`.
- **Size guard**: a test that, on the fixture semester, the summary grows by no more
  than a bounded number of bytes per course and per department.

## Done when

- The ticket-02 parts of Acceptance 7 pass: totals, `fullSectionsAt` and `totalsAt`,
  null `takenFirst5m`, slot round and group for both config shapes, the hash changing
  with a schema version, and the validators rejecting version 1.
- `node --test frontend/test/manifestData.test.mjs` passes with v2 fixtures.
- `make check` is green.
- `uv run pytest tests/test_site_sizes.py` passes.
- With local data: `make site-generate && make site-sizes` exits 0, and its table and
  the cadence measurements are in Comments.

## Comments

- The summary uses the complete folded section runs, including retired courses
  and sections and the true latest observation for archived terms. The published
  history series and archived raw events retain the configured milestone window.
  A temporary SQLite fixture verifies both behaviors.
- Milestone metadata comes from `get_milestones`. The summary builder copies and
  sorts the records by time, and the publication validator requires the v2 fields.
- Modern Web Guidance's JavaScript guide was retrieved from the offline cache.
  The cross-check covered collection handling and JSON validation. The new code
  validates the existing decoded JSON and uses the loader's URL and decoding APIs.

### Real-data budget check

`make site-generate && make site-sizes` after compaction. Sizes are raw bytes divided
by 1,024. The three department overages make `site-sizes` exit 1. Course index blobs
are pending ticket 04.

```text
Semester     Summary KB  Largest department KB  Course index KB
Fall 2025    88.0 OK     MATH 196.1 OVER        —
Fall 2026    128.5 OK    MATH 330.3 OVER        —
Spring 2026  100.4 OK    MATH 251.5 OVER        —
Spring 2027  59.1 OK     MATH 21.8 OK           —
Summer 2025  17.5 OK     MATH 17.5 OK           —
Summer 2026  40.6 OK     CHEM 72.6 OK           —
```

| Semester | Summary v1 at `31d68ccb` | Summary v2 before compaction | Courses | Course availability within courses | Semester history | Departments |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fall 2025 | 220.8 | 286.1 | 261.7 | 135.2 | 13.9 | 7.6 |
| Fall 2026 | 220.9 | 317.2 | 256.6 | 133.3 | 49.8 | 7.5 |
| Spring 2026 | 232.3 | 304.1 | 273.7 | 140.6 | 19.3 | 8.1 |
| Spring 2027 | 214.0 | 259.6 | 250.6 | 130.2 | <0.1 | 6.5 |
| Summer 2025 | 30.7 | 46.6 | 38.2 | 20.0 | 2.1 | 3.8 |
| Summer 2026 | 37.1 | 72.0 | 42.3 | 21.7 | 21.9 | 4.8 |

Course rows are now fixed-order arrays on disk. The manifest loader restores named
fields and gets the course code from the map key. The summary carries availability
status and copy for full courses because the grid reads them. The department blobs
carry the detailed availability data. A Node check ran the frontend loader against
all six generated semesters and verified 1,841 course records and their grid state
against the previous publication.

Rebuilding `31d68ccb`'s website data and blob builders in memory against the same
databases showed that all three MATH blobs already exceeded 175 KB. Fall 2026 MATH
is byte-identical. Spring 2026 MATH grew by 1,931 bytes and Fall 2025 MATH by 997 bytes
in ticket 02. The replay now uses the latest stored course and section state for
archived terms, which primarily changed their current sections and availability.
The compact summary publication preserves every department blob reference from
`e6957f63`.

Fall 2026 MATH is 338,205 bytes. Its largest fields are `sectionHistory` (220,221),
`averageHistory` (71,637), `timestamps` (18,152), `sections` (9,518), `availability`
(9,266), and `events` (5,645). Object keys, separators, and smaller fields make up
the remaining bytes.

Seconds from each slot start to the first and second subsequent stored snapshots.
The database records observations only when data changes.

| Slot | Spring 2026 | Fall 2025 |
| --- | ---: | ---: |
| P1 Y4+ | 80 / 104 | 228 / 288 |
| P1 Y3 | 90 / 127 | 126 / 163 |
| P1 Y2 | 141 / 164 | 155 / 180 |
| P1 Y1 | 138 / 169 | 229 / 259 |
| P2 Y4+ | 20 / 42 | 29 / 53 |
| P2 Y3 | 27 / 50 | 1850 / 3082 |
| P2 Y2 | 37 / 61 | 48 / 82 |
| P2 Y1 | 23 / 46 | 41 / 72 |
| P3 ALL | 42 / 66 | 42 / 69 |
- 2026-12-07 (lead): summary ≤160 KB in all six semesters (max Fall 2026 128.5 KB). Department MATH blobs (Fall 2025 196, Fall 2026 330, Spring 2026 252 KB) exceed 175 KB but predate this ticket; moved to ticket 03. Wire format changed without a hash bump: regenerate site output from scratch before the first deploy. Resolved in change xvotmxunxsto.
