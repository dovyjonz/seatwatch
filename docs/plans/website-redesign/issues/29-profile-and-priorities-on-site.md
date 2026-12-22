# 29: Your profile, your slot per course and overrides on the site

Status: resolved
Blocked by: 28 (data and shared vectors), 24 (table component), 27 (heatmap default column hook)
Size: subtle
Touches: `src/seatwatch/website/static_manifest.py` (priorities blob), `src/seatwatch/services/website_service.py`, `frontend/src/manifestData.mjs`, new `frontend/src/model/priority.mjs` and `model/profile.mjs`, `model/slots.mjs` (remove `seatwatch.slot`), `components/slotStrip.ts`, a new `components/profileControl.ts`, a new `components/registerPanel.ts`, `pages/course.ts`, `pages/courses.ts`, `components/watching.ts`, `templates/*.jinja` (panel and column skeletons), `frontend/src/ui/components.css`, tests. Hot: `static_manifest.py`, `website_service.py`, `manifestData.mjs`, `components.css`, `browser-smoke.spec.mjs`. Reserved: unified `MANIFEST_VERSION = 3` (§14.3: whichever of 29 or estimator 03 lands first bumps 2 -> 3 and reserves all four optional per-semester keys `priorities`, `tags`, `forecast`, and `forecastLive`; the second stays on 3).
Milestone: R3-C

## Work

Spec §14.2 describes the screens. Everything uses existing components (strip, `.seg`,
KPI type, tags, the shared table, `<details>`, `<dialog>`), so nothing looks bolted on
(owner, 2026-12-09).

1. **Publish**: when `data/priorities/<slug>/latest.json` exists for a published
   semester, the build copies a trimmed version (courses' tiers, permission, `programs`,
   `fetchedAt`; no requisite text, Decision 39) as a content-addressed `priorities` blob
   referenced per semester in the manifest (`MANIFEST_VERSION = 3`, §14.3; if not already on v3,
   bump 2 -> 3 and reserve optional `priorities`, `tags`, `forecast`, and `forecastLive` keys).
   No file → no reference and no priority UI; that is a normal state. Validators on both sides
   reject version 2. Size: under 150 KB raw for Spring 2027 (checked by `make site-sizes`).
2. **Profile control** (replaces the strip's native "Your slot" select, handover item 5):
   a button at the strip's end reading `Set your year and major` or, once set,
   `Y3 · Computer Science`. It opens a `<dialog>` with Year as a `.seg`
   (`Y1 Y2 Y3 Y4 Y5+`) and Major as one `<select>` grouped by school with `<optgroup>`
   (each school ends with `Undeclared`), from the blob's `programs` (the latest published
   term that has a priorities blob; with no such term the button is hidden).
   Terms without a blob still show the button and use the saved profile only for the strip.
   Saved as `seatwatch.profile` `{year, school, major, undeclared}` via
   `safeStorage.mjs`. Remove `seatwatch.slot` and its code (no migration). The strip
   highlights the slots whose group contains your year (spec §3 "Year in group"; Y5+ is
   Y4+). On a Course page it outlines only that course's slot for you. With no profile,
   nothing is highlighted.
3. **Your slot per course** (`model/priority.mjs`, same rules as `rules.py`, run against
   28's `round_cases.json` by `node --test`): round, slot label and slot time, or
   `permission`, `notListed` (`Not open to you`: your year and major are in no tier), or
   `unknown` (course not in the list: `Not in the priority list`).
4. **Overrides** (owner item 6): per semester and course, `seatwatch.overrides`
   `{<slug>: {<course>: "P1"|"P2"|"P3"|"permission"|"notListed"}}`. An override wins over the list and
   is marked `set by you` with a `Reset` button.
5. **Course page: "Can I register?" panel**, the first block after the title row,
   replacing the Your slot KPI (the other KPIs stay). See §14.2 for layout and copy. It
   holds your slot and its time or countdown, why (the tier text that matched, e.g.
   `2nd priority: 3 year UG SCAI Computer Science`), the override control, `Priorities as of
   {fetchedAt}`, a `<details>` "Who registers when" listing the four tiers as written, and
   a slot for ticket 30's verdict. `notListed` reads `Not open to you` with the tiers shown
   open, so the reader sees who can register. Ended terms show no panel. No requirements
   block (Decision 39).
6. **Courses page**: a `Your slot` column (round label, `perm`, or `P1*` when overridden;
   `no` for not listed, `?` for unknown; sortable) after Left, and a `My slot` filter
   `Any / Open to me / P1 / up to P2`, in the URL as `slot=` (`open`, `p1`, `p2`; absent =
   Any) alongside the existing params. `Open to me` hides `notListed` courses.
   Phone: the slot label sits under the Left cell.
7. **Heatmap and Watching**: the heatmap's default column (ticket 27) and Watching rows use
   the per-course slot.
8. **States**: no priorities blob → no panel, column or filter; profile not set → the panel
   reads `Set your year and major to see your slot` with the profile button; `before` and
   `live` show the slot and countdown; after your slot opened the panel shows the live
   seats state from the KPIs (`open now`, `opened Tue 15:00`).

## Done when

- `node --test`: `priority.mjs` passes every case in
  `tests/fixtures/priorities/round_cases.json`; profile and override storage round-trip.
- pytest: the new manifest version with and without a priorities file; the validators
  reject the previous version.
- Playwright on the fixture site (Spring 2027-shaped, fixed clock before P1): with profile
  Y3 / SCAI Computer Science, a fixture course with that major in tier 2 shows `P2 Y3` and
  its time in the panel and in the Courses column; overriding to P1 shows `set by you` and
  survives reload; Reset restores P2; a permission course shows `Permission only`; a course
  whose tiers don't include the profile shows `Not open to you` and `Open to me` hides it; with no priorities blob none of this renders; the
  dialog traps focus and closes with Escape; at 390 px nothing overflows.
- `make check`, `make test-browser`, with local data `make site-generate && make
  site-sizes`. Design-shots of the course page (panel) and courses page in Comments.

## Comments

- 2026-12-10 (cross-spec review): fixed typo (`published published`), reserved optional `priorities`/`tags`/`forecast`/`forecastLive` manifest keys so 09 and 32 avoid extra version bumps, and note that estimator ticket 10 fixes `rules.py:121-124` (`<n> year UG <SCHOOL> Undeclared` keeping `year`) in `round_cases.json` — keep `priority.mjs` aligned with `round_cases.json`.
- 2026-12-10 (Claude review fix): unified on a single `MANIFEST_VERSION = 3` across 03/09/29/32 (no v4 bump).
- 2026-12-11: when this ticket publishes `data/priorities/<slug>/latest.json`, add its digest to `compute_semester_hash` (`src/seatwatch/website/checksums.py`). Otherwise a changed list with no new snapshot is never published.

- 2026-12-12: All 39 JS round cases passed against the unchanged shared fixture. Python covers the normalization vectors. Profile and term/course override storage round-tripped, including Clear and Reset.
- 2026-12-12: Pytest covered optional v3 publication, priorities-only invalidation, and replacement of v2 pointers. Frontend tests rejected v2 manifests and checked blob integrity. The blob shares identical normalized rules and preserves original tier wording.
- 2026-12-12: The fixture site built and Playwright discovered 53 tests. Registration coverage includes P2 and its time, persisted P1 and Reset, permission, filtering, Watching, the archived strip, no-blob states, Escape and focus containment, and 390 px. Browser execution and light/dark captures at 390, 768 and 1440 px are pending with the lead per the brief.
- 2026-12-12: `make site-generate` and `make site-sizes` passed with copied local data. Spring 2027 priorities were 101,537 bytes raw. The generated list gives Y3 Computer Science P1 Y3 at 11:00 for PHIL 210 and P2 Y3 at 11:00 for ANT 285/SOC 212.
- 2026-12-12: Modern Web Guidance informed the native modal and accordion, shared sortable table and its click fallback, and token-based light/dark styling. The existing Level control and native My slot select retain their ordinary form keyboard behavior.
- 2026-12-12: The fixture-only `make check` reached 811 passing Python tests and the known `PermissionError: [Errno 1] Operation not permitted` from the webhook loopback bind. With that test deselected and the local-data estimator reference module omitted, `make check` passed, including 246 frontend unit tests and the production build.
