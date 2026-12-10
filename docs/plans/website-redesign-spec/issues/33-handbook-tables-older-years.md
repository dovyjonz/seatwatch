# 33: Handbook category tables: entry years 2021–2024

Status: ready-for-agent (then ready-for-human: the owner reviews each year's table)
Blocked by: 31 (format and engine)
Size: pattern
Touches: `src/seatwatch/handbooks/2021.csv`…`2024.csv`, `src/seatwatch/handbooks/plans/2021.csv`…`2024.csv`, `programs.toml`, `shared.csv` (old-framework shared lists), `equivalents.csv`, `tests/handbooks/`.
Milestone: R3-A (starts), owner review in R3-C

## Work

Same method and format as 31, for entry years 2024 (Y3), 2023 (Y4), 2022 and 2021 (Y5+ /
historical backtest cohorts under `Fall X -> Spring X+1 -> Summer X+1`).
2021 and 2022 extract cleanly with pdfplumber (`NU Academic Handbook 2021.pdf`,
`… 2022.pdf`, not the 2022 Canva copy); 2023 and 2024 need OCR. Programs and schools
differ (SEDS and SMG; Anthropology, History, WLLC).

In the **same pass**, emit `src/seatwatch/handbooks/plans/2021.csv`…`2024.csv` in ticket 31's
study-plan schema (`handbook_year, program, study_year, term, course, source_page`) where cheap
(saved for post-Spring-2027 estimator testing — **off v8's critical path**, estimator Decision 23):
- `plans/2021.csv` and `plans/2022.csv`: extract cleanly from native text (reference parser:
  `output/estimator/bt/handbook.py`, read-only).
- `plans/2024.csv`: seed from `output/estimator/bt/plans2024.csv` (read-only).
- `plans/2023.csv`: capture during the 2023 OCR pass if cheap, or defer if grids slow down tags.

No code changes: if the engine needs one, note it in Comments and make it in a follow-up to 31's files.

## Done when

- Four category CSVs (`2021.csv`…`2024.csv`) exist (plus `plans/*.csv` for any study plans
  captured in the same pass, at least native-text `2021`/`2022` and seeded `2024`)
  with `source_page` on every row; `uv run pytest tests/handbooks` passes
  with spot checks: 2021 CS Tech elective has MATH 351/407/417, PHYS 270, ROBT 310/407;
  2024 adds MATH 322 and ROBT 205/305/414; 2023 has `Writing core`; `load_study_plans()` loads
  present plan files cleanly and every program maps through `programs.toml`.
- `seatwatch handbooks review --year <y>` for each year prints no unexplained unmatched rows.
- Ends `ready-for-human` until the owner signs off each year in Comments.
- `make check-fast`.

## Comments

- 2026-12-10: extended to emit `plans/2021.csv`…`2024.csv` in the same pass (2021/2022 native text via `handbook.py` pattern, 2024 seeded from `plans2024.csv`, 2023 alongside OCR) so estimator v8 (ticket 10) gets full cohort coverage for Fall 2025 / Spring 2026 backtests and Spring 2027 Y3–Y4 without a second OCR pass.
- 2026-12-10 (Claude review fix): took study-plan extraction off v8's critical path (estimator Decision 23 dropped `D` from v8 for Spring 2027); keep as cheap optional output without delaying category tags.
