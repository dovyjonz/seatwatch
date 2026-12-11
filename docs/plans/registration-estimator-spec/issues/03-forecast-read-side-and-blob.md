# 03: Forecast read side, verdicts and the site blob

Status: resolved
Blocked by: 02; 10 (it adds the required `thresholds` and per-course `tiersDigest` to the forecast JSON); redesign ticket 04 (it takes `MANIFEST_VERSION = 2` in the same files)
Size: pattern
Touches: `src/seatwatch/forecast/read.py` (new), `src/seatwatch/main.py` (`forecast show`), `src/seatwatch/website/static_manifest.py` (hot), `src/seatwatch/services/website_service.py` (hot), `frontend/src/manifestData.mjs` (hot), `frontend/src/model/forecast.mjs` (new), `tests/fixtures/forecast/verdict_cases.json`, `tests/forecast/`, `frontend/test/forecast.test.mjs`, `docs/architecture.md`
Milestone: E2

## Work

Spec §3.1 (matching), §3.3, §3.4, §4 first paragraph, Decision 24; unified `MANIFEST_VERSION = 3`
(covers `forecast`, `forecastLive`, `priorities`, and `tags` as optional per-semester manifest
references; whichever of 03 or redesign 29 lands first bumps 2 -> 3 and reserves all four keys,
and the second stays on 3). Rounds come from `seatwatch.priorities.rules`
(redesign 28) in Python and the redesign's `priority.mjs` in JS; `read.py` and
`forecast.mjs` take a slot (or `permission`, `notListed`, `unknown`) as input and don't
match rules themselves.

1. `read.py` (plain Python, no pandas): load and validate the JSON (**require** top-level
   `thresholds` with per-round cutoffs and `fillsBy`; reject files missing it — no fallback to
   Python constants that JS lacks); `verdict(slot_result, course, section, now, live_full)`,
   `fills_by(section)` plus a two-state helper comparing `fills_by` against the reader's slot
   (`often full by the time your slot opens` when `fillsBy <= your_slot`, `usually still open at
   your slot, fills later` when `fillsBy > your_slot`, or `usually has seats` when null), and
   `reasons(slot_result, course, section, limit)` giving §3.5's ordered wording (`demand` computed
   here from `p1`/`p2` and the resolved slot, including `No earlier priority group before your
   slot` when slot is after `P1 Y4+`, sum ahead == 0, and `sum(p1) > 0`; **suppress `demand`
   whenever `course.tiersChanged` is true**). Reuse `seatwatch.priorities.rules` for CLI/helper
   round lookup. Slot times from `registration.py`.
2. `forecast.mjs`: the same functions over the blob, pure, no DOM, validating required
   `thresholds` identically.
3. `verdict_cases.json` with ≥ 25 cases (§3.4 list) carrying its own `thresholds` object, plus
   reason cases — one or more for each §3.5 code (including `history` with `as`, zero-ahead
   `demand` with `sum(p1) > 0`, and suppressed `demand` when `tiersChanged` is true), the
   two-state `fills_by` phrasing, order, and limit — run by `tests/forecast/test_verdicts.py` and
   `frontend/test/forecast.test.mjs`.
4. `seatwatch forecast show --semester … --year … [--school … --major …] [--course …]`:
   the `personal.py` table (course, section, instructor, seats, your slot, verdict,
   fills by), riskiest first. Because Decision 22 omits `tiers` from the forecast JSON,
   `forecast show` loads `data/priorities/<slug>/latest.json` (via `seatwatch.priorities`)
   to resolve per-course rounds/slots before calling `read.py` (gracefully showing
   `unknown` / `usually fills by` if no priorities file exists).
5. Site build: when `data/forecasts/<slug>.json` exists for a published semester, compare each
   course's `tiersDigest` against `data/priorities/<slug>/latest.json` (when present) and attach
   boolean `"tiersChanged": true` to any course whose live tiers differ (stripping `tiersDigest`
   from the published blob if unneeded in JS), then emit it as a content-addressed `forecast` blob
   referenced in the manifest (`MANIFEST_VERSION = 3`, reserving optional `forecast`,
   `forecastLive`, `priorities`, and `tags` per-semester keys if not already on v3). Change the
   Python and JS manifest validators together. No reader accepts version 2. Make
   `_prune_unreferenced_publication_files` (`website_service.py:686-713`) keep referenced
   `forecast` (and `forecastLive`) blobs. Expose a loader in `manifestData.mjs` that returns
   `null` when the semester has no forecast.
6. `docs/architecture.md` glossary: "Forecast", "Verdict", "Your round", in a few lines,
   with the file location and that training is offline.

## Done when

- Spec criteria 4, 5 and 6 (the manifest half; the page half is in redesign 30).
- `make check` green (both validators, new tests).
- A site generated locally with a fixture forecast has the blob; without it, none.

## Comments

- 2026-12-10: spec cleanup — removed stale `your_round`/`your_slot`/`rule_matches` wording in item 1 that contradicted the top paragraph (rounds come from `seatwatch.priorities.rules` and `priority.mjs`; thresholds come from `forecast/verdicts.py` `VERDICT_THRESHOLDS` / `USUALLY_FILLS_BY`).
- 2026-12-10 (cross-spec review): noted that `forecast show` loads `data/priorities/<slug>/latest.json` for rounds (since Decision 22 omitted `tiers` from forecast JSON) and reserved optional `forecastLive`/`priorities`/`tags` manifest keys so 09/29/32 avoid extra manifest version bumps.
- 2026-12-10 (Claude review fixes): made `thresholds` required in JSON (no fallback; `verdict_cases.json` carries its own), unified `MANIFEST_VERSION = 3` across 03/29/09/32, switched `fills_by` to two-state wording (`often full by the time your slot opens` vs `usually still open at your slot, fills later`), and added Python-side `tiersDigest` -> `tiersChanged` comparison with `demand` suppression.
- 2026-12-11 (criterion 4): 28 shared verdict cases passed in pytest and Node, along with fills-by wording, reasons and threshold validation. Python checks the matched slots through `priorities.rules`. Node uses resolved slots from the shared priority fixtures until redesign 29 supplies `priority.mjs`.
- 2026-12-11 (criterion 5): Compared the SCAI / Computer Science / Y3 CLI output for 857 Spring 2027 sections across 416 courses with the frozen `personal.py` inputs and matcher. Slots agreed for 178 courses. The other 238 differences follow §3.1: 237 old default P3 results became `notListed`, and ELCE 301L's old default P1 Y3 became `unknown`. No additional differences came from the comma, cross-list or permission changes. The old v7 forecast was rejected for missing thresholds.
- 2026-12-11 (criterion 6 and local publication): The fixture site added the manifest v3 blob, updated its digest when a cross-list priority changed and omitted the reference after file removal. Pruning kept the previous build's referenced forecast. Isolated `seatwatch deploy --force --output-dir …` runs with and without the real v8 input confirmed a verified 201,015-byte forecast blob and no reference after removal.
- 2026-12-11 (checks): `make check` hit the documented subscription webhook sandbox denial on loopback bind. With that test deselected, all checks passed (774 Python tests, 201 Node tests, Ruff, ty, frontend lint and types, and Vite build). `uv run --group forecast pytest tests/forecast tests/priorities` passed 143 tests with five skips.
