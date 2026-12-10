# 31: Handbook category tables: rule engine and entry years 2026 and 2025

Status: ready-for-agent (then ready-for-human: the owner reviews each year's table)
Blocked by: 28 (`priorities/aliases.toml` canonical majors)
Size: subtle
Touches: new `src/seatwatch/handbooks/` (`2026.csv`, `2025.csv`, `plans/2026.csv`, `plans/2025.csv`, `shared.csv`, `equivalents.csv`, `programs.toml`, `loader.py`, `resolve.py`), `src/seatwatch/main.py` (a `handbooks` subcommand; hot), `tests/handbooks/`. No frontend.
Milestone: R3-A (starts), owner review in R3-C

## Work

Evidence: `evidence/round3.md` "Handbooks". Owner, 2026-12-09: a student follows the
handbook of their entry year, and category contents differ significantly between years.
Decision 36: one-time agent extraction, owner review, committed tables; rules resolved
against the live course list at build time.

Scope: the engine plus the 2026 (Y1) and 2025 (Y2) handbooks, which cover the new and the
old framework. Ticket 33 adds 2021–2024 with the same format and no code changes.

1. **Extract** each handbook (`~/Documents/Codex/2026-12-06/referenced-chatgpt-conversation-this-is-an/outputs/NU Academic Handbook <year>*.pdf`;
   2021 and 2022 text via pdfplumber, the 2023–2026 Canva captures via tesseract at 2×,
   reading the page image where a grid is garbled). One row per (program, category, item):
   `handbook_year, program, school, category, tag, kind, item, source_page`, where
   - `kind` is `list` (item = a course code, cross-lists as written), `rule` (item in the
     small rule language below) or `shared` (item = a `shared.csv` list id);
   - `tag` is the short filter label (`Major req`, `Tech elective`, `NatSci elective`,
     `SocSci elective`, `Hum elective`, `Kazakh`, `Ethics`, `Writing core`, `ASC 200`,
     `AI literacy`, `Sustainability`, `Open Box`, track names such as `BBA: Finance`);
   - general, open and free electives are not extracted (they match almost everything).
   Title-only lists (ECE electives) are mapped to codes with the term's catalog titles; an
   unmatched title stays a row with `item` empty and goes on the review list.
2. **Rule language** (`resolve.py`): `dept:PHYS,CHEM,BIOL,GEOL level>=100`,
   `dept:CSCI level>=200 !required`, `!code:HST 100`, combinable with spaces; `!required`
   excludes the same program's `Major req` items. Cross-listed courses match on any code;
   old codes map to new through `handbooks/equivalents.csv` (old code, new code), seeded
   with the WCS → ASC rows of `src/seatwatch/forecast/equivalents.py` / estimator spec §3.2.1
   (`WCS 300`→`ASC 300`, `WCS 301`→`ASC 301`, `WCS 200`→`ASC 201`, `WCS 240`→`ASC 202`). Keep
   in sync with `forecast/equivalents.py`.
3. **Program map** (`programs.toml`): per handbook year, program name → (school, the
   priority list's canonical major from `priorities/aliases.toml`), so a profile's major
   and year pick one program table. Academic year runs **`Fall X -> Spring X+1 -> Summer X+1`**
   (`acad_year_start = year if season == "Fall" else year - 1`). Entry year =
   `acad_year_start - (year of study - 1)`: for Fall 2026 and Spring 2027 (`acad_year_start = 2026`),
   Y1 = 2026, Y2 = 2025, Y3 = 2024, Y4 = 2023, Y5+ = 2022 (with 2021 also loadable).
4. **Recommended study plans in the same pass (optional for cutover, off v8's critical path)**
   (`plans/2026.csv`, `plans/2025.csv`, and `load_study_plans()` in `loader.py`, plain Python —
   no pandas/sklearn): while reading each program's pages for category tags, also capture its
   semester-by-semester recommended 4-year schedule if cheap (saved for post-Spring-2027 estimator
   testing — estimator v8 no longer depends on handbooks, Decision 23). Schema:
   `handbook_year, program, study_year, term, course, source_page` (`study_year` integer `1..6`,
   `term` in `Fall|Spring`, program name matching `programs.toml`). Seed `plans/2026.csv` from
   `output/estimator/bt/plans2026.csv` (read-only); capture `plans/2025.csv` during the 2025
   handbook pass (or defer `plans/2025.csv` if schedule grids slow down tag extraction).
5. **Review gate**: `seatwatch handbooks review --year <y>` prints, per program, each
   category with its resolved course count for Spring 2027, every empty or unmatched
   row, and the recommended study-plan row count per program/year/term. The ticket ends
   `ready-for-human` until the owner signs off each year in Comments.

## Done when

- `2026.csv`, `2025.csv` and `shared.csv` exist (plus `plans/*.csv` for any study plans captured
  in the same pass), every row has a `source_page`, and
  `uv run pytest tests/handbooks` passes: the rule language (5+ cases), cross-list and
  WCS→ASC matching, entry-year mapping (`Fall X -> Spring X+1 -> Summer X+1`), `load_study_plans()`
  when plan files are present, and spot checks against the evidence (2026 CS
  Tech elective includes `PHYS 421` and all 18 named courses; 2021 CS Tech elective has the
  6 named courses (only if 33 has landed; else skip); 2026 core has `SCAI 101` as `AI literacy`; 2025 has `Writing core`).
- `seatwatch handbooks review --year 2026` prints no unmatched rows other than those
  listed in Comments with a reason.
- `make check-fast`.

## Comments

- 2026-12-10: unified handbook study-plan extraction (`plans/2026.csv`, `plans/2025.csv`, `load_study_plans()`) into this ticket's single pass so estimator v8 (ticket 10) shares the same parsed tables without OCR-ing the PDFs twice; clarified academic year `Fall X -> Spring X+1 -> Summer X+1` and updated stale `forecast/equivalents.py` note (`c05ff204`).
- 2026-12-10 (Claude review fix): took study-plan extraction off v8's critical path (estimator Decision 23 dropped `D` from v8 for Spring 2027); keep study plans as cheap extra output for post-Spring-2027 testing, never blocking site tags.
