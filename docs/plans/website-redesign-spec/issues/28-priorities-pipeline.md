# 28: Priority lists: download, parse, refresh during registration

Status: resolved
Blocked by: none
Size: subtle
Touches: new `src/seatwatch/priorities/` (`download.py`, `parse.py`, `rules.py`, `aliases.toml`, `__init__.py`), `src/seatwatch/main.py` (a `priorities` subcommand group), `settings.toml` and `src/seatwatch/config.py` (`priorities_url` on `Semester`, which is `extra="forbid"`, `config.py:41,135`), `pyproject.toml` + `uv.lock` (pdfplumber), `scripts/setup_vps.sh` (units are heredocs there, `:69-209`; add a oneshot service + timer the same way), `docs/operations.md`, `docs/architecture.md` (glossary), `tests/priorities/`, `tests/fixtures/priorities/`. Hot: `pyproject.toml`/`uv.lock`, `Makefile` only if needed.
Milestone: R3-A

## Work

Evidence: `evidence/round3.md` "Priority PDF". The estimator spec
(`docs/plans/registration-estimator-spec/spec.md` §3.1, in the owner's jj change
`kvpqnylv`) describes the same rule grammar for the forecast; this ticket builds it once,
in plain Python, and the estimator's ticket 01 imports `seatwatch.priorities.rules`
instead of writing its own (Decision 33).

1. **Settings**: each semester gets `priorities_url`, e.g. Spring 2027
   `https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument&name=course_requirements&termid=826&academiclevel=1`
   (same `termid` as its `registrar_url`). Add it for Spring 2027 and Fall 2026; older terms
   have none and get no priorities (a normal state).
2. **Download** with the existing downloader's HTTP settings
   (`src/seatwatch/automation/downloader.py`): save the PDF to
   `data/priorities/<semester-slug>/<YYYYmmddTHHMMSS>.pdf` only when its text differs from
   the latest one (compare the parsed JSON, since `CreationDate` changes every download).
3. **Parse** (`parse.py`, pdfplumber imported inside the function): rows with a digit in
   column 0 and 12 cells are courses; rows with only column 0 are headings (skip). Per
   course code (cross-lists keep the full joint code, as the catalog does): `title`,
   `credits` (US, ECTS), raw `prereq`, `coreq`, `antireq` text (whitespace collapsed; kept
   for the estimator's features, never published on the site, Decision 39), `permission` (any tier cell is the permission text), and
   `tiers`: four lists of rules. Write
   `data/priorities/<slug>/latest.json` plus a timestamped copy:
   `{schemaVersion: 1, semester, fetchedAt, pdfCreatedAt, programs: {<school>: [majors]}, courses: {...}}`.
4. **Rules** (`rules.py`, no third-party imports). Each priority item becomes
   `{school, major, year, undeclared}` (nulls where absent):
   - bare school code (case-folded: `SoE` = `SOE`) → `{school}`;
   - `<n> year UG <SCHOOL> [(pending graduation)] [(ND-CC)] [Major] [(pending graduation)]`
     → `{school, year: min(n, 5), major?}` (5 means "5th year or later");
   - `Undeclared <SCHOOL>` and `<n> year UG <SCHOOL> Undeclared` → `{school, undeclared}`;
   - a bare major → `{major}` with `school` from the same PDF's year forms;
   - permission text makes no rule.
   Majors written with commas ("World Languages, Literature and Culture") stay one major:
   split items against the known-majors list (all majors named in year forms plus
   `aliases.toml`), never on bare commas. `aliases.toml` (tracked, owner-editable) maps name
   variants to one canonical major and old school codes to new ones
   (`SEDS`, `SMG` → per-major new school; the PSIR, WLLC/Linguistics and Six-Year Medical
   variants in the evidence).
   `programs` = per school, canonical majors from year forms, plus `Undeclared`.
5. **Round for a profile** (`rules.py`, mirrored in JS by ticket 29 through a shared vector
   file): profile `{year 1–5, school, major | undeclared}`. A rule matches when every
   non-null field matches. Majors (Decision 34, the estimator's semantics): canonicalise
   both sides through `aliases.toml`, then equal case-insensitively, else one contains the
   other with the contained text ≥ 6 characters. Years: a rule year 4 matches profile 4
   and 5+; a rule year 5 (pending graduation, 5–7 in the PDF) matches only 5+. School: from
   the PDF's own year forms, never the census. Your round = the first of
   tiers 1–3 with a matching rule (tier n = round n). The registrar never runs a 4th
   round, so rules in the 4th column count as tier 3 (owner, 2026-12-09). **No matching
   rule in any tier → `notListed`: you can't register this course** (owner, 2026-12-09:
   "priorities are explicitly listed; if you are not in this list, you don't get to
   register"). A `permission` cell with no matching rule → `permission`. A course absent
   from the PDF → `unknown` (no claim either way). Your slot = `P{round} Y{year}` (`Y4+`
   for 4 and 5), or the round's single slot when its group is `ALL` (`P3`) (Decision 34).
6. **Commands**: `seatwatch priorities refresh [--semester …]` (download + parse; with
   no semester, every semester that has `priorities_url` and is inside its registration
   window: from 14 days before its first slot to its last deadline), `seatwatch priorities
   parse <pdf> --semester …` (offline), `seatwatch priorities show --semester … --year …
   (--major … | --undeclared --school …) [--course …]`.
7. **Production unit** (written into `scripts/setup_vps.sh`; running it is ticket 13,
   owner): a oneshot `seatwatch-priorities.service` with `MemoryMax=500M` and a timer every 60 min. It
   changes data, not code, so it keeps running through the freeze. Document it in
   `docs/operations.md` (budget table) and the glossary in `docs/architecture.md`.
8. **pdfplumber** moves into `[project].dependencies`, imported only inside `parse.py`'s
   function, so no other process pays for it (Decision 32). Note in Comments that the
   estimator spec's rule "pdfplumber only in the `forecast` group" changes.

## Done when

- `tests/fixtures/priorities/` holds a few-page cut of `output/estimator/prio/sp27.pdf`
  (or its extracted table rows as JSON if the PDF cut is impractical) and a shared vector
  file `round_cases.json` (≥ 25 cases: each item form, ND-CC, pending graduation, year 5+,
  comma major, alias, undeclared, permission, not listed in any tier, a tier-3-only course, a 4th-column-only course (→ round 3), a course absent from the PDF, cross-list). `uv run pytest
  tests/priorities` passes.
- With `output/estimator/prio/sp27.pdf`: `seatwatch priorities parse` yields 430 courses,
  283 with prereqs, 26 with coreqs, 19 with antireqs, 31 permission cells, and no rule with
  an unknown major (printed review list is empty or each entry is added to `aliases.toml`).
- `seatwatch priorities show --semester "Spring 2027" --year 3 --major "Computer Science"`
  prints a round, `notListed`, `permission` or `unknown` for every course; spot-check 5 against the PDF in Comments.
- `seatwatch --help` and every `priorities` subcommand's `--help` exit 0; `make check-fast`.
- No network in tests (the downloader is faked).

## Comments

- 2026-12-09. Spring 2027 parsed as 430 courses, 283 with prerequisites, 26 with
  corequisites, 19 with antirequisites, and 31 permission cells. The unknown-major
  review list was empty. History and Chemistry appear only as bare majors in this
  PDF; the alias table recognizes them and leaves their rule school unspecified.
  `priorities show` produced a result for all 430 courses for Y3 Computer Science.
  Five spot checks against the PDF:
  - CSCI 151 (p. 30) → `P1 Y3`. Computer Science appears in tier 1.
  - WCS 210/ASC 200 (p. 6) → `P2 Y3`. Tier 1 is first-year only and tier 2 includes SCAI.
  - ANT 110 (p. 17) → `P3`. SCAI appears in tier 3, whose configured group is `ALL`.
  - CSCI 299 (p. 30) → `permission`. Tier 1 gives the instructor permission instruction.
  - BBA 201 (p. 1) → `notListed`. Its only tier is first-year GSB Business Administration.
  Decision 32 changes the estimator spec's “pdfplumber only in the `forecast`
  group” rule. `pdfplumber` is a main dependency loaded inside the PDF parser.

- Review round 1. The parser now discovers comma-bearing majors from year forms,
  including `Philosophy, Politics and Economics` without an alias entry. Spring
  2027 counts, programs, course rules, and the empty review list matched the
  previous run. `round_cases.json` carries `aliases`, `normalization`, and
  `roundCases`. The Python tests check alias parity with `aliases.toml` and run
  both vector sets.

- 2026-12-09: resolved in d0bdd4b0 (built in the estimator run; review round 1 fixed comma majors from year forms and put the alias table and raw-item cases into round_cases.json).
- 2026-12-10: estimator ticket 10 updates `"<n> year UG <SCHOOL> Undeclared"` (17 rules in 17 Spring 2027 courses) to keep `year` instead of dropping it, updating `round_cases.json:42-43` and regenerating `latest.json`.

**2026-12-11 (estimator ticket 10).** An Undeclared rule with an explicit year
now retains that year. Re-parsing the December 9 Spring 2027 PDF changed 17
`1 year UG SSH Undeclared` rules in 17 courses. The bare `Undeclared <SCHOOL>`
form still applies across years.
