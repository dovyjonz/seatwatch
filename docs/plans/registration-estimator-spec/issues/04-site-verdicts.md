# 04: Your program picker and verdicts on the course and courses pages

Status: wontfix (2026-12-09: replaced by `docs/plans/website-redesign-spec/` tickets 29 and 30)
Blocked by: 03; redesign tickets 06, 07, 08, 10, 14 (10 because it edits the same pages and smoke test the same day; run before redesign 12)
Size: pattern
Touches: the redesign's course page and courses page modules under `frontend/src/pages/` and `frontend/src/components/`, the year picker component, `frontend/src/ui/components.css` (hot, only if a tag variant is missing), `frontend/test/browser-smoke.spec.mjs` (hot), site fixtures
Milestone: E3

## Work

Spec §4 and §3.4. Load the `modern-web-guidance` skill first (redesign §2). Retrieve
the guides for forms/select, accessibility and sortable-table, and record them in
Comments.

- Extend the redesign's `Pick your year` control with optional school and major selects
  (major options follow the school; from the forecast's `programs`), stored as
  `seatwatch.program` through `safeStorage.mjs`. The control appears where the redesign
  puts it (Your slot KPI, heatmap answer panel). Nowhere else.
- Course page: per-course Your slot KPI; `At your slot` column (verdict tag + `usually
  fills by …`); answer-panel line; `Forecast from …` line with the "How the forecast
  works" `<details>` (text in spec §4).
- Courses page: `At your slot` column (best section), sortable like the others, and the
  `Likely open at my slot` filter in the existing filter bar.
- Verdict tags reuse the redesign's tag component and its colour tokens (likely open =
  its open/seats colour, risky = its near-full colour, likely full = its full colour).
  Add no new colours.
- The Why disclosure (spec §4) with §3.5 reasons.
- Every state in spec §4, including no forecast and `ended`.

## Done when

- Spec criteria 6 (page half), 7, 8 and 13 (site half) pass in `make test-browser` with fixture data.
- `make check` green. The Comments list the guidance used.

## Comments

- 2026-12-09: wontfix. The owner's round-3 requests moved the picker and the verdicts into the redesign: ticket 29 (profile = year + major, per-course slot from the priority list, overrides) and ticket 30 (verdicts, prominent "Can I register?" panel). This ticket's Done-when items 7, 8 and 13 (site half) move to 30.
