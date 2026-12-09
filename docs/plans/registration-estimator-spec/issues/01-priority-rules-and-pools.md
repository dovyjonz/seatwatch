# 01: Priority rules and eligible pools

Status: ready-for-agent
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
