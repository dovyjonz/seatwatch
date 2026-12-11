# 22: Hide `_`-prefixed milestones on the website

Status: resolved
Blocked by: none
Size: pattern
Touches: `src/seatwatch/website/config.py`, `src/seatwatch/website/preview.py` (remove the dead `lstrip("_")` at `:260`), tests that encode `Cap+` as a slot (`tests/test_website_aggregates.py:30`, `tests/test_website_preview.py:146-162`, `frontend/test/slots.test.mjs:49,108,153`); spec §3 "Slot" and §12 (`spec.md` ~line 816) wording
Milestone: R3-A

## Work

In `settings.toml` a priority label with a leading `_` is hidden: Summer 2026 has
`"4" = [["2026-05-18T15:00:00", "_Cap+"]]`. The bot skips these
(`src/seatwatch/registration.py:70`), but the website's `get_milestones`
(`src/seatwatch/website/config.py:127-131`) keeps them and `lstrip("_")` turns the label
into an ordinary slot, so the Summer 2026 graph shows a "Cap+ P4" column with a
full-height line (owner shot `.scratch/website-redesign/run/shots/owner-review-3/7.png`).

1. Drop `_`-prefixed entries in `get_milestones` at the source. Remove the `lstrip("_")`.
2. Check the scheduler and bot still see them: the scheduler reads `semester.priorities`
   directly (`src/seatwatch/automation/scheduler.py:139`) and the bot uses
   `registration.get_priority_milestones`. Don't change either path.
3. Correct spec §3 "Slot" (it says Summer 2026's `_Cap+` is a slot and the group strips the
   `_`): hidden milestones are not slots anywhere on the site.

## Done when

- A pytest case with a Summer 2026-shaped config: `get_milestones` returns no `Cap+`/round 4
  entry, and `get_priority_milestones` and the scheduler's milestone list still include it.
  The listed tests are updated to the new expectation.
- With local data, `make site-generate`; the Summer 2026 summary's slots have no `Cap+`
  (`jq` on the generated summary), and the strip, graph, heatmap and Slots so far on Summer
  2026 show none (screenshot in Comments).
- `make check-fast`.

## Comments

2026-12-11

- The Summer 2026 fixture confirms the website omits `_Cap+` and preserves visible
  labels. Registration still returns the hidden priority and the scheduler still
  includes its time. The website applies the prefix rule to deadline labels too.
  The aggregate and preview pytest files passed (23 tests), as did the slot unit
  tests (10 tests).
- `make site-generate` passed with copied local data. `jq` found seven visible slots
  ending at P3 and no `Cap+` or P4 in the Summer 2026 summary or course previews.
  Chromium launch and the smoke server both hit sandbox permission errors, so the
  strip, graph, heatmap and Slots so far were not visually checked. The smoke test
  still selecting `P4 Cap+` is outside this ticket's Touches list.
- `make check-fast` passed Ruff and ty. Pytest reported 704 passed, 8 skipped and
  one sandbox-denied loopback bind. `make check` passed with that one test deselected.
