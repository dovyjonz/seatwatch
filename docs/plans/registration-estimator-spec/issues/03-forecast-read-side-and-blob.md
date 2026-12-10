# 03: Forecast read side, verdicts and the site blob

Status: ready-for-agent
Blocked by: 02; redesign ticket 04 (it takes `MANIFEST_VERSION = 2` in the same files)
Size: pattern
Touches: `src/seatwatch/forecast/read.py` (new), `src/seatwatch/main.py` (`forecast show`), `src/seatwatch/website/static_manifest.py` (hot), `src/seatwatch/services/website_service.py` (hot), `frontend/src/manifestData.mjs` (hot), `frontend/src/model/forecast.mjs` (new), `tests/fixtures/forecast/verdict_cases.json`, `tests/forecast/`, `frontend/test/forecast.test.mjs`, `docs/architecture.md`
Milestone: E2

## Work

Spec §3.1 (matching), §3.3, §3.4, §4 first paragraph; reserved `MANIFEST_VERSION = 3`
(redesign 29 takes 4; swap if it lands first). Rounds come from `seatwatch.priorities.rules`
(redesign 28) in Python and the redesign's `priority.mjs` in JS; `read.py` and
`forecast.mjs` take a slot (or `permission`, `notListed`, `unknown`) as input and don't
match rules themselves.

1. `read.py` (plain Python, no pandas): load and validate the JSON; `verdict(slot_result,
   course, section, now, live_full)`, `fills_by(section)` (plus a helper comparing `fills_by`
   against the reader's slot: `before` / `at` / `after` / `never`), and `reasons(slot_result, course,
   section, limit)` giving §3.5's ordered wording (`demand` computed here from `p1`/`p2` and the
   resolved slot, including the zero-ahead positive wording `No earlier priority group before your
   slot` when slot is after `P1 Y4+`, sum ahead == 0, and `sum(p1) > 0`). Read per-round
   thresholds and `fillsBy` from the forecast JSON's `thresholds` object (falling back to
   `forecast/verdicts.py` `VERDICT_THRESHOLDS` / `USUALLY_FILLS_BY` when absent in minimal
   fixtures) so Python and JS stay in lockstep when final thresholds are locked after handbooks
   land (Decision 24). Reuse `seatwatch.priorities.rules` (for CLI/helper round lookup — do not
   duplicate rule matching or threshold constants). Slot times from `registration.py`.
2. `forecast.mjs`: the same functions over the blob, pure, no DOM.
3. `verdict_cases.json` with ≥ 25 cases (§3.4 list) plus reason cases, one or more
   for each §3.5 code (including a `history` reason with `as` and a zero-ahead `demand`
   case with `sum(p1) > 0`), `fills_by` relative position (`before`/`at`/`after`), the order,
   and the limit, run by
   `tests/forecast/test_verdicts.py` and `frontend/test/forecast.test.mjs`.
4. `seatwatch forecast show --semester … --year … [--school … --major …] [--course …]`:
   the `personal.py` table (course, section, instructor, seats, your slot, verdict,
   fills by), riskiest first. Because Decision 22 omits `tiers` from the forecast JSON,
   `forecast show` loads `data/priorities/<slug>/latest.json` (via `seatwatch.priorities`)
   to resolve per-course rounds/slots before calling `read.py` (gracefully showing
   `unknown` / `usually fills by` if no priorities file exists).
5. Site build: when `data/forecasts/<slug>.json` exists for a published semester, emit
   it as a content-addressed `forecast` blob and reference it in the manifest
   (`MANIFEST_VERSION = 3`; also reserve optional `forecastLive`, `priorities`, and `tags`
   per-semester manifest keys if not already present so tickets 09, 29, and 32 avoid extra
   manifest-version churn). Change the Python and JS manifest validators together. No
   reader accepts version 2. Make `_prune_unreferenced_publication_files`
   (`website_service.py:686-713`) keep referenced `forecast` (and `forecastLive`) blobs: it keeps only summary
   and department blobs today, so it would delete the forecast. Expose a loader in `manifestData.mjs` that returns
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
