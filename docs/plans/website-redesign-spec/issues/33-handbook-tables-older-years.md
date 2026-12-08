# 33: Handbook category tables: entry years 2021–2024

Status: ready-for-agent (then ready-for-human: the owner reviews each year's table)
Blocked by: 31 (format and engine)
Size: pattern
Touches: `src/seatwatch/handbooks/2021.csv`…`2024.csv`, `programs.toml`, `shared.csv` (old-framework shared lists), `equivalents.csv`, `tests/handbooks/`.
Milestone: R3-A (starts), owner review in R3-C

## Work

Same method and format as 31, for entry years 2024 (Y3), 2023 (Y4), 2022 and 2021 (Y5+).
2021 and 2022 extract cleanly with pdfplumber (`NU Academic Handbook 2021.pdf`,
`… 2022.pdf`, not the 2022 Canva copy); 2023 and 2024 need OCR. Programs and schools
differ (SEDS and SMG; Anthropology, History, WLLC). No code changes: if the engine needs
one, note it in Comments and make it in a follow-up to 31's files.

## Done when

- Four CSVs exist with `source_page` on every row; `uv run pytest tests/handbooks` passes
  with spot checks: 2021 CS Tech elective has MATH 351/407/417, PHYS 270, ROBT 310/407;
  2024 adds MATH 322 and ROBT 205/305/414; 2023 has `Writing core`.
- `seatwatch handbooks review --year <y>` for each year prints no unexplained unmatched rows.
- Ends `ready-for-human` until the owner signs off each year in Comments.
- `make check-fast`.

## Comments
