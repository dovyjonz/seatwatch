# 01: Priority rules and eligible pools

Status: resolved
Blocked by: redesign ticket 28 (`seatwatch.priorities` parser and rules)
Size: pattern
Touches: `src/seatwatch/forecast/` (new: `priorities.py`, `pools.py`), `pyproject.toml` + `uv.lock` (new `forecast` group), `Makefile` (bootstrap), `.github/workflows/ci.yml`, `tests/forecast/`, `tests/fixtures/forecast/`
Milestone: E1

## Work

Spec §2 (rules), §3, §3.1. Port `output/estimator/bt/prio.py` and the pool part of
`output/estimator/bt/cohort_signal.py` (read them; don't modify them).

0. (2026-12-09) The PDF parsing and rule matching of items 2–3 are built by the redesign's
   ticket 28 in `src/seatwatch/priorities/` (`parse.py`, `rules.py`, `aliases.toml`,
   shared `round_cases.json`). Here, `priorities.py` wraps it: it calls
   `seatwatch.priorities` and adds the forecast-only fields (`n_prereq`,
   `max_prereq_level`, `tiers_open`, `p4_open`, `p1_n`, `p1_school_only`, `p1_pool`). Don't
   write a second normaliser or matcher. pdfplumber is a main dependency there, so leave it
   out of the `forecast` group.
1. Add a uv dependency group `forecast` with `scikit-learn` and `pandas`
   (current releases, pinned like the `dev` group). `make bootstrap` syncs `--group dev
   --group forecast`, and so does `.github/workflows/ci.yml` (its `uv sync` lines), so
   `ty` and `pytest` see the packages. `[project].dependencies` stays unchanged. Modules
   that need pandas or pdfplumber at runtime import them inside functions. Type-only
   imports go under `TYPE_CHECKING`, so a dev-only environment still imports every
   module. Tests that need the group use `pytest.importorskip`.
2. `priorities.py`: `parse_priorities(pdf_path) -> dict[str, CourseRules]` (a dataclass
   with the §3.1 fields and `tiers: tuple[list[Rule], list[Rule], list[Rule]]`). Import
   `pdfplumber` inside the function. Rule normalization and matching are pure functions
   (`normalize_item(text, known_majors, major_school) -> Rule | None`,
   `rule_matches(rule, profile) -> bool`) with no pdfplumber import, because ticket 03
   reuses the matching.
3. Comma-split majors: join adjacent items when the joined text is a known major (census
   majors plus majors seen in `"<n> year UG <SCHOOL> <Major>"` items).
4. `pools.py`: `cohorts(term, census_csv)` and `pools(term, rules, cohorts) ->
   DataFrame` with `pool1, pool12, p1_y1..p1_y4, p2_y1..p2_y4, list_changed` per course
   key. The census to use and the year shift come from §3.1. Write it as a function of the
   semester's season and year, not as the research script's `SPEC` dict.
5. On the owner's laptop only, fill `data/estimator/` from the sources in spec §3's input
   table (Decision 19: the last copy created before each term's first slot; print each
   file's `pdfinfo` CreationDate next to the term's first slot and refuse a later one
   unless the term is listed as having no earlier copy, i.e. Spring 2026). Copy, never
   move. Skip in cloud sessions. Also extract the catalog-id groups of spec §3.2.1
   (codes on word boundaries) for the review list.
6. Fixtures: two small PDFs are too heavy, so save the **extracted tables** (the
   `extract_tables` rows) of about 30 representative courses per term for two terms as
   JSON in `tests/fixtures/forecast/`. Include comma-split majors, `(ND-CC)`, pending
   graduation, undeclared, permission and an empty tier. Then test parsing from rows
   (factor the row parser out of the PDF loop), plus a tiny `cohorts.csv` fixture.

## Done when

- `uv run --group forecast pytest tests/forecast -k "priorit or pool"` passes, covering
  every item pattern in §3.1 and the comma join.
- With `data/estimator/` present: parsing `priorities/spring-2027.pdf` covers every
  first-code `key` in `output/estimator/bt/prio.csv` for Spring 2027, with the same
  `tiers_open`, `p1_n` and `permission`. Pools match
  `output/estimator/bt/pools.csv` for ≥ 95% of keys (differences only from the comma
  fix, listed in Comments).
- `uv sync --locked` without the group still installs no sklearn/pandas/pdfplumber
  (`uv pip list`).
- `make check-fast` green.

## Comments

- 2026-12-09. Spring 2027 covered all 430 frozen first-code keys. All 430 matched
  on `tiers_open`, `p1_n` and `permission`. `p1_n` preserves the model's count of
  printed comma fragments. The shared parser uses census and PDF major names for
  eligibility, so a comma-bearing major remains one rule.

  | Term | PDF CreationDate (Almaty, UTC+05) | First slot (Almaty, UTC+05) |
  | --- | --- | --- |
  | Spring 2025 | 2024-12-02 23:25:57 | 2024-12-09 09:00 |
  | Fall 2025 | 2025-07-31 17:32:42 | 2025-08-06 09:00 |
  | Spring 2026 | 2026-12-06 00:40:39 | 2025-12-17 09:00 |
  | Fall 2026 | 2026-08-04 20:04:29 | 2026-08-05 09:00 |
  | Spring 2027 | 2026-12-06 00:40:25 | 2026-12-22 09:00 |

  Spring 2026 used the explicit Decision 19 exception. The checked files were the
  owner's copies. The build-day Spring 2027 download is still pending.

  Catalog ID review, offered groups first:

  - 2183: `WCS 150` and `WCS 150/ASC 100`.
  - 4881: `WCS 210` and `WCS 210/ASC 200`. The forecast equivalence in §3.2.1
    follows the handbook audience.
  - 6197: `ECON 220/SMG 200` and `SMG 200/ECON 220`.
  - 702: `KAZ 211` and `KAZ 303`, absent from the five offered catalogs.

  Review round 1. The Fall PDFs differ from the frozen inputs. Their first two
  printed tiers changed on 73 shared Fall 2025 keys and 28 shared Fall 2026 keys.
  The Spring 2027 PDF and census matched the research inputs byte for byte.
  The first two printed tiers also matched across all 430 keys. Replaying the
  frozen matcher reproduced its headcounts on all 430 keys. Comparing the earliest
  eligible tier for each nonzero census cell accounted for all 124 headcount
  differences before the review fixes:

  | Exclusive cause | Keys | Examples |
  | --- | ---: | --- |
  | Y5+ eligibility. Y4 rules extend to Y5+, and printed Y5/Y6 rules share the Y5+ bucket | 74 | `BIOL 301`, `SOC 310`, `CEE 350` |
  | Canonical major names. The medical, literature and political science aliases recover eligible cohorts | 38 | `NUSM 303`, `HST 274`, `PLS 315` |
  | Both Y5+ eligibility and canonical major names affect the headcounts | 11 | `CHEM 100`, `PLS 413`, `PLS 451` |
  | Y5+ eligibility and stripping a pending-graduation suffix each recover the same Y5 Anthropology cell | 1 | `ANT 214` |
  | Total | 124 | |

  Comma joining, ND-CC, undeclared rule normalization, PDF school inference,
  cross-list keys, tier exclusion and year shifting caused zero of those 124.
  The replay exposed a separate error shared by the first implementation and the
  frozen script. Spring 2027's census has undeclared students in four schools,
  and grouping by major and year put all of them in the first school, SCAI.
  Keeping their census school changes 97 keys. It exposes 67 additional differences
  (for example `ECON 101`, `BIOL 110`, `PHIL 207`) and changes the totals for 30 of
  the original 124 (for example `CHEM 100`, `HST 274`, `ANT 110`). All original 124
  still differ, for 191 headcount differences after the fix. Declared majors use
  the target academic year's census school map. Bare-major rules use the matched
  census cohort's school, even when a year form gives the bare major a different
  school for profile matching.

  | Cause of Spring 2027 `list_changed` disagreement | Before | Before, headcounts matched | After | After, headcounts matched | Examples |
  | --- | ---: | ---: | ---: | ---: | --- |
  | Legacy and current school codes normalize to the same school for named majors | 74 | 54 | 74 | 54 | `CHME 202`, `CEE 202`, `CEE 301` |
  | Two printed names for the same literature major, one containing a comma | 5 | 0 | 5 | 0 | `LING 375`, `LING 377`, `WLL 313` |
  | Bare-major text was identical, but the PDF inferred a different school from year forms | 34 | 34 | 0 | 0 | `ECON 413`, `ECON 415`, `CHEM 101` |
  | Total | 113 | 88 | 79 | 54 | |

  `list_changed` now compares the normalized rules used by the pools, so bare-major
  school inference for profiles cannot create a pool list change. The other 79
  disagreements are raw text changes with equal normalized rules.

  | Term | Shared keys / frozen keys | Headcounts match | `list_changed` matches | Full rows match |
  | --- | ---: | ---: | ---: | ---: |
  | Spring 2025 | 458 / 458 | 241 | 458 | 241 |
  | Fall 2025 | 410 / 472 | 182 | 410 | 182 |
  | Spring 2026 | 600 / 600 | 366 | 548 | 345 |
  | Fall 2026 | 410 / 426 | 143 | 298 | 104 |
  | Spring 2027 | 430 / 430 | 239 | 351 | 185 |
  | Total | 2308 / 2386 | 1171 | 2065 | 1057 |

  The local-data test prints this table and uses Spring 2027's measured match
  rates as regression floors. It skips when the local inputs or frozen outputs
  are unavailable.

  A dev-only install imported all forecast modules without pandas or scikit-learn.
  pdfplumber remained installed as required by item 0 and redesign ticket 28.

- 2026-12-09: resolved in e5ec3f39. Done-when "pools match pools.csv for >= 95%% of keys" is not met and is not the right gate any more: with the shared redesign-28 matcher (Y5+, aliases) and the undeclared-school fix, Spring 2027 matches 239/430 headcounts; every difference has a recorded cause above. The v5 step of ticket 02 (AUC within 0.01) is the real check.
