# Registration estimator: spec

Status: live since 15 Dec 2026 ([record](../ovh-combined-cutover.md)). 01–03, 05–07, 09 and 10
are resolved; 04 is wontfix, replaced by redesign tickets 29 and 30. Left: 08, which needs
Spring 2027 round 3 data (24 Dec 2026).
Source: owner request 2026-12-05: an estimator that answers "will I be able to register
this course, will it fill very quickly, quickly or slowly, might it be dropped later".
Research ran 2026-12-05 to 06 in this conversation. Its record is `evidence/research.md`,
and its scripts and frozen forecasts are in `output/estimator/` (untracked). Owner,
2026-12-06: "if there are no further signals from the data, i think we are done ...
save our progress and input your suggestions on other things + integrate it into
website / bot".
Checked: jj change `ktnyvyws` (git `3fbc55c0`, bookmark `estimator-run`, tickets 01, 02 and redesign 28 landed); v7 audit and v8 signal hunt recorded in `evidence/v7-audit-and-v8-benchmarks.md` (2026-12-10). The website redesign
(`docs/plans/website-redesign-spec/`) round-3 tickets 29–33 are specified and ready; this spec's
site tickets build on them. Not checked: the registrar's confirmation of priority tiers = rounds (Decision 6).
Builds on: `docs/plans/website-redesign-spec/spec.md` (its §3 "Your year", §7.1 course
page, §7.2 courses page, ticket 10 Mini App, ticket 13 cutover, §10 freeze).

## 1. Goal and what's missing

Before registration, a student should see, for each course and section they care
about: **when can I register for it** (their slot, which depends on year and, through
the registrar's priority lists, on school and major) and **will a seat still be there
when my slot opens**. The site shows this on the redesigned course and courses pages.
The bot shows it in `/watch`, `/watches` and the Mini App.

The model exists as research scripts (v4, `evidence/research.md`). It beats copying
last term in every slot: calibrated AUC 0.88–0.95 for round 1 and 0.77–0.83 for rounds
2–3. v5 is the same model with Fall 2025 added as a training term (Decision 14), which
lifts mean AUC by 0.01–0.015 in both backtest directions. Spring 2027 forecasts v1–v5
are frozen with hashes for scoring after registration. Ticket 02 shipped **v7** (Decision 21)
on 2026-12-09; the 2026-12-10 audit (`evidence/v7-audit-and-v8-benchmarks.md`) found
post-open `late_added` leakage, a deterministic `SEEDS` no-op, and 233 empty-slot probability
jumps on Spring 2027. **The product ships Lean v8** (Decision 23, ticket 10): clean
pre-registration evaluation, `FEATS_CORE`, 10-seed `max_features=0.4` HGB, priority-aware
empty-step damping, and locked thresholds embedded in the forecast JSON (handbook signal `D`
and `RF` are deferred past Spring 2027). What's missing:

| Item | Today | Ticket |
| --- | --- | --- |
| Priority lists as structured rules ("who registers in which round") | resolved (`e5ec3f39`, with redesign 28) | 01 |
| Eligible pools from census headcount | resolved (`e5ec3f39`) | 01 |
| Model, backtest and forecast build as a repo command | v7 resolved (`c05ff204`) | 02 |
| Lean v8 upgrade (leakage/bug fixes, `FEATS_CORE`, empty-step damping, locked thresholds + `tiersDigest`) | benchmarked in `evidence/v7-audit-and-v8-benchmarks.md` | 10 |
| Forecast file, read side (Python and JS), website blob | none | 03 |
| "Your program" picker, verdicts on course and courses pages | redesign has a year-only picker, no forecast | redesign 29, 30 (was 04) |
| Bot profile, verdict lines, Mini App profile API | bot has no profile (`subscriptions/models.py:7-24`) | 05 |
| Mini App profile picker and verdicts | redesign ticket 10 builds the Mini App watches | 06 |
| Final forecast on the VM, bot table, deploy | — | 07 |
| Score the frozen forecasts on real Spring 2027 results | — | 08 |
| Live re-forecast after each slot opening during registration (Decision 11) | research: round-2 update only, HGB | 09 |

## 2. Rules (agents run in parallel with the redesign)

- **The redesign's rules apply** (its §2): its hot files, Modern Web Guidance for every
  ticket that writes HTML, CSS or client JS (04, 06), pure logic in
  `frontend/src/model/*.mjs`, DOM in `.ts`, no edits to `instructor_normalization.py`.
- **Hot files shared with the redesign**: `static_manifest.py`, `website_service.py`,
  `manifestData.mjs`, `Makefile`, `pyproject.toml` with `uv.lock`. Merge one ticket at a
  time, after any redesign ticket touching the same file.
- **Reserved version**: `MANIFEST_VERSION = 3` covers all estimator and round-3 website blobs
  together (`forecast`, `forecastLive`, `priorities`, and `tags` are all optional per-semester
  references under v3; whichever of ticket 03 or redesign 29 lands first bumps 2 → 3 and reserves
  all four keys, and the second stays on 3). Both validators change in the same ticket; no reader
  accepts version 2.
- **The VM never trains.** scikit-learn and pandas go in a uv dependency group
  `forecast`, never in `[project].dependencies`. pdfplumber is a main dependency since
  the redesign's ticket 28 (the VM refreshes priority lists during registration, redesign
  Decision 32); it is imported only inside the PDF parse function. Only `seatwatch forecast build`,
  `backtest` and `score` import them, and they import lazily inside those commands. The
  read side (ticket 03) is plain Python.
- **Inputs are local and untracked**, under `data/estimator/` (section 3). Tests use
  small fixtures in `tests/fixtures/forecast/`, never `data/`. Cloud sessions have no
  `data/`.
- **Production**: only ticket 07 touches the VM, bot DB or Cloudflare, run by the owner.
- **Don't touch** `output/estimator/`: it holds the frozen forecasts and their hashes.
  Copy from it, never write to it.
- **Words**: slots are named as the redesign names them: `P1 Y4+`, `P1 Y3`, `P1 Y2`,
  `P1 Y1`, `P2 …`, `P3`. The research files call them `R1Y4 … ALL`; `R1Y3` = `P1 Y3`,
  `ALL` = `P3`.
- jj, no co-author trailers. Never print tokens or Telegram IDs.

## 3. Inputs and the forecast command (tickets 01, 02)

Code goes in a new package `src/seatwatch/forecast/`. Commands are subcommands of
`seatwatch forecast` in `src/seatwatch/main.py` (as `db` is, `main.py:294`).

Inputs, all under `data/estimator/` (documented in `docs/operations.md` by ticket 02):

| Input | File | From |
| --- | --- | --- |
| Priority PDFs, one per term, **as published before the term's first slot** (Decision 19) | `priorities/<semester-slug>.pdf` | Spring 2025: `output/estimator/prio/sp25.pdf` (created 2 Dec 2024). Fall 2025: `~/Downloads/…, Fall 2025.pdf` (31 Jul 2025). Spring 2026: `output/estimator/prio/sp26.pdf` (regenerated 6 Dec 2026; no earlier copy exists). Fall 2026: `~/Downloads/…, Fall 2026 (5).pdf` (4 Aug 2026, the last before 5 Aug 09:00). Spring 2027: a fresh download on build day (Decision 10) |
| Census headcount by major × year | `cohorts.csv` (term, dim_level, dim_school, dim_major, y, value, value_flag) | copy `output/estimator/hb/cohorts.csv` (from nu-statistics `enr_by_major_yos`, read-only) |
| Spring 2025 round-1 XLS backfill | `xls/<semester-slug>/*.xls` | the files listed in `output/estimator/laptop_xls_index.csv` for Spring 2025, timestamps before the DB's first snapshot |
| Enrollment history | the per-semester SQLite DBs in `data/` | as today |

Registration slots come from `settings.toml` `[semesters."<name>".priorities]` through
`registration.get_priority_milestones` (`registration.py:27`). Spring 2025 is not in
`settings.toml` but its labels are needed as history. Its slots go in a small table in
`src/seatwatch/forecast/past_slots.py`: 9 Dec 2024 09/11/13/15:00, 10 Dec the same, ALL
11 Dec 09:00 (from `estimator2.py:39-45`). Settings win for any term they define
(Decision 13). Semester slugs come from `website.config.semester_to_slug`. The
`laptop_xls_index.csv` row for each copied XLS goes along as
`xls/<slug>/index.csv` (columns ts, file), so timestamps aren't parsed from names.
Optional: `grades.csv` (copy of `output/estimator/nuspace/all_grades.csv`), only if ticket
02 has to restore grade features.

### 3.1 Priority rules (ticket 01)

**The parser is the redesign's ticket 28** (`seatwatch.priorities`, redesign Decision 33):
`parse.py` reads the table and `rules.py` normalises and matches items. This ticket's
forecast code imports it and adds the forecast-only fields. What it yields, per
course code (cross-listed codes split on `/`, each code its own entry):

- requisite features, read from the **unparsed** requisite text: `has_prereq`,
  `has_coreq`, `has_antireq` (non-empty), `n_prereq` (count of course codes) and
  `max_prereq_level` (highest level among them), as v4 does (`prio.py:21-37`). The text
  joins codes with `AND`/`OR` and no grouping (20 of 283 Spring 2027 courses mix both), so
  the two counts are wrong as statements of what a student needs: `WLL 349` lists 37
  alternatives joined by `OR`, which is one requirement, not 37, and an `OR` list's
  highest level overstates its bar. They are model inputs only: no reason (§3.5), verdict
  or page ever shows them. v6 tests dropping them (§3.2, Decision 20);
- `permission`: true when a tier's text is a permission instruction ("Instructor's
  Permission Required", "Registration by School admin", "Add Course form" …);
- `tiers_open` (non-empty count of the PDF's 4 priority columns), `p4_open`, `p1_n`,
  `p1_school_only`, and `p1_pool`: v4 uses all of these (`prio.py:21-37`,
  `estimator2.py:226-230`);
- `tiers`: for tiers 1, 2, 3, a list of **rules**. Each rule is
  `{school: str|null, major: str|null, year: int|null, undeclared: bool}`:
  - a school code (`SEDS`, `SoE`, `SCAI`, `SSH`, `SMG`, `GSB`, `SOM`, case-folded to
    upper) → `{school}`;
  - `"<n> year UG <SCHOOL>[ (pending graduation)][ <Major>]"` → `{school, year, major?}`;
  - `"Undeclared <SCHOOL>"` → `{school, undeclared: true}`. The year-qualified
    `"<n> year UG <SCHOOL> Undeclared"` also retains `year`;
  - a `(ND-CC) ` prefix is dropped;
  - anything else is a major name → `{major}`, with `school` filled from the census
    major→school map for the term's structure (Fall 2026 census for 2026+ terms, else
    the older one) when it matches a census major (major matching below), else null;
  - permission and "You are not in the current priority" texts make no rule.
- Majors written across a comma ("World Languages, Literature and Culture") must come
  back as one major. Fix this with a known-majors list (census majors plus the majors
  named in `"<n> year UG"` items), not by guessing at commas.

**Major matching** (rules vs census and vs a profile) is the research's
(`cohort_signal.py:57-59`): case-insensitive equal, or one contains the other with the
contained text at least 6 characters. Exact matching misses names like "Linguistics and
World Literature" and "Electrical Engineering".

A profile `{school, major, year}` matches a rule when every non-null field of the rule
matches the profile (school case-insensitive equal, major as above, `year` 4 also
matches 5 and 6). A profile needs school and major for a round. **Your round** for a
course is the first tier with a matching rule (tier n = round n; the PDF's 4th column
counts as tier 3, because the registrar never runs a 4th round, owner 2026-12-09). **No matching rule in any
tier means you can't register the course: `notListed`** (owner, 2026-12-09: "priorities
are explicitly listed; if you are not in this list, you don't get to register a course";
this replaces "else 3"). A course whose four cells are all blank has no list to be missing
from: everyone is in round 1 (seen in the 2026-12-22 P1 slots). **Your slot** is `P{round} Y{year}` with year written `Y1`,
`Y2`, `Y3` or `Y4+` (5 and 6 → `Y4+`), and `P3` for round 3. A course with `permission`
and no matching rule gives `permission`. A course missing from the PDF gives `unknown`
(no slot; `personal.py`'s "round 1" is dropped). The redesign's
`tests/fixtures/priorities/round_cases.json` holds these cases; this spec's verdict
vectors take their expected rounds from it. Schools come from the PDF's year forms; the
census map is used only for pools.

**Cross-listed code order.** History lookups match a cross-listed course under any
of its codes when its first code has no history (`SMG 200/ECON 220` in Fall 2025 is
`ECON 220/SMG 200` in Fall 2026). This is the only order flip in the five terms.

**Cross-listed courses** (`ANT 214/SOC 214`, 12 in Spring 2027): the forecast keys every
course by the catalog's course code, as the site and bot already do (the full joint
code). Its tiers are the union of the tiers of each listed code, and a student's round is
the earliest any code gives.

**Eligible pools** (from `cohort_signal.py`): project the last census published before
registration to the term (Fall terms: census Y(n-1) becomes Yn; Y1 kept). For each
course and tier, sum the headcount of the (major, year) cells any rule matches (a
school-only rule matches every major in the school). Tier 2 excludes cells already in
tier 1. Per year: `p1_y1..p1_y4`, `p2_y1..p2_y4`, plus `pool1`, `pool12` and
`list_changed` (1st-tier rules differ from the same-season previous term's).

### 3.2 Model (ticket 02)

Port `output/estimator/bt/estimator2.py` (v4) and its helpers (`timeline.py`, the XLS
merge) into `src/seatwatch/forecast/`. Keep: per-slot labels, instructor-matched
history with course fallback, second same-season term back, other season, instructor
popularity, department × level prior, priority features, pools and demand ahead of each
slot, the shallow `HistGradientBoostingClassifier` averaged over seeds, isotonic
calibration on out-of-fold predictions, monotone smoothing across slots (in that order:
calibrate each slot, then smooth). **Drop** grade features and handbooks (Decision 7).

The port is done in two steps, so each is measured on identical data (Decision 17):

1. **v5 as is.** Reproduce v5 and record its backtest (criterion 1).
2. **v6.** Then make these two changes, and nothing else:
   - **Calibration on the same model.** v4/v5 fit the isotonic calibrator on single-seed
     out-of-fold predictions (`estimator2.py` `oof`, `seeds=(0,)`) but apply it to the
     3-seed average trained on all rows. Averaging pulls predictions toward the middle,
     which fits the underconfidence in the Fall 2026 P1 Y1 reliability table (predicted
     0.3–0.5 → 55% full, 0.5–0.7 → 81%, 0.7–0.9 → 94%). v6 computes the out-of-fold
     predictions with the same seeds as the final model (course-grouped 5-fold over all
     training rows, a course grouped across terms). Then it compares isotonic with
     logistic recalibration (one intercept and slope on the logit, per slot) by
     out-of-fold Brier. It keeps isotonic unless logistic is better in both backtest
     directions. No other calibrators: with three training terms the comparison can't
     separate more (research.md).
   - **Course equivalents and section-type aliases** (§3.2.1).
   - **Requisite counts** (Decision 20): rerun the backtest without `n_prereq` and
     `max_prereq_level` (the `has_*` flags stay, since "has a prerequisite" is true
     whatever the grouping). If mean AUC drops by no more than 0.005 and mean Brier
     rises by no more than 0.002 in both backtest directions, drop them; otherwise keep
     them, and record the numbers and that they are coarse proxies.

### 3.2.1 Course equivalents and section types

The model finds a section's history by its course key (the first code of a cross-list,
`WCS 210/ASC 200` → `WCS 210`) and its exact section type. Both broke in Fall 2026.

**Renamed and repurposed courses.** The WCS department became ASC. The 2026 handbook
replaces the old writing core ("WCS 150 and one WCS 200-level core course", 2025
handbook) with `ASC 200: Academic Writing, Science Communication and Media Literacy`,
and makes `ASC 100: English for Academic Purposes` a requirement only for students
with IELTS below 6.5 (Owner, 2026-12-07: ASC 200 ≡ WCS 150 in the handbooks). The
registrar cross-lists them as `WCS 210/ASC 200` and `WCS 150/ASC 100`, so the old codes
mislead. In Spring 2027, `WCS 210/ASC 200` (33 sections, 1146 seats, 1st-priority
list: first-years of every school) is the successor of `WCS 150` (Spring 2026: 36
sections, 720 seats), not of Spring 2026's `WCS 210` (8 sections, a list of 9
engineering and science majors). v5 forecasts its P1 Y1 at 0.18–0.43 from WCS 210's
history, while WCS 150 was 0% full at P1 Y1 in all three past Springs.

`src/seatwatch/forecast/equivalents.py` holds a small tracked table, like
`past_slots.py`. Each row is `(course code, target terms, history terms, predecessor
key or None)`; "before T" means every term before T, "from T" T and later:

| Course | Targets | History terms | Predecessor | Source |
| --- | --- | --- | --- | --- |
| `WCS 210/ASC 200` | from Spring 2027 | before Fall 2026 | `WCS 150` | 2026 handbook core; owner |
| `WCS 210/ASC 200` | from Spring 2027 | Fall 2026 | None | Fall 2026's offering was the 2nd-year 200-level core under the old handbook, not the first-year course |
| `WCS 150/ASC 100` | any | before Fall 2026 | None | ASC 100 is English for Academic Purposes, not Rhetoric and Composition; Fall 2026's `WCS 150/ASC 100` is the same course and counts |
| `ASC 300` | any | before Fall 2026 | `WCS 300` | 2025 → 2026 handbook elective lists: Undergraduate Speaker Consultant I → Peer Tutor I |
| `ASC 301` | any | before Fall 2026 | `WCS 301` | same, II |
| `ASC 201` | any | before Fall 2026 | `WCS 200` | Introduction to Public Speaking (not offered under ASC yet) |
| `ASC 202` | any | before Fall 2026 | `WCS 240` | Writing for Digital Media (not offered under ASC yet) |

`None` means no history from those terms: the section is treated as new for that
lookup. A row changes every history lookup for that course and term: same-season
(`s_`, `s2_`), other-season (`o_`), instructor popularity's `p_new_course`, the
department × level prior (the predecessor's department and level), `cap_ratio`,
`list_changed` (compared against the predecessor's 1st-tier rules) and the `history`
reason (§3.5). It changes nothing else. In the backtests the rows touch only the Fall
2026 test's `ASC 300`/`ASC 301` (2 sections) and its `WCS 150/ASC 100` (2 sections,
permission only); Fall 2026's `WCS 210/ASC 200` keeps its `WCS 210` history.

Handbooks don't give a predecessor for the other new Spring 2027 codes, so they stay
new: `SCAI 101` (2 sections, 1500 seats, in the CS plan where WCS 150/HST 100 used to
be, a new course, not a rename), `SSH 111`, `CEE 352`/`CEE 353`, `PHIL 101`, `ASC 110`.
`DMG 100` is in the 2026 plans but not offered in Spring 2027.

**Section types.** From Fall 2026 the registrar writes types in upper case (`Int` →
`INT`, `Wsh` → `WSH`, `ClinPract` → `CLINPRACT`) and splits labs `B` into `PLB`
(physics), `CHLB` (chemistry) and `CLB` (computing). History matching is exact, so in
Spring 2027 about 74 of 857 sections (`PHYS 162` and `161` labs, `CHEM` labs,
`CSCI 151` labs, internships) have no history although their courses ran in Spring
2026. The Fall 2026 test has the same loss. Matching compares types case-insensitively
and treats `PLB`, `CHLB` and `CLB` as `B`. This is a v6 change too, under the same
keep rule as the equivalents (always ships).

**Finding candidates.** `build` and `backtest` print, as a review list:
- every course whose 1st-tier rules name a different set of years, or a different
  school-only/major-list kind, than its history course's in that history term;
- courses whose seat total changed by more than 3×;
- (course, type) pairs with no history whose course has history under another type;
- codes with no history at all, largest seat total first.

The owner adds rows, using the handbooks (`output/estimator/hb/`, plans in
`bt/plans2024.csv` and `bt/plans2026.csv`); the code never guesses them.

The priority PDFs' requisite text names courses with the registrar's catalog id
(`WCS 150/ASC 100 Advanced English for Academic Purposes (2183)`). Two codes with one id
are one catalog course. Across all PDFs (Spring 2025 to Spring 2027, both summers) that
happens 3 times: `WCS 150` = `WCS 150/ASC 100` (2183); `KAZ 211` = `KAZ 303` (neither
offered in the five terms); and the `ECON 220/SMG 200` order flip. The id parser must
match codes on word boundaries: a loose pattern reads "BE**TWEEN** 200" in requisite
text as a course `TWEEN 200`.
`WCS 210/ASC 200` (4881) keeps `WCS 210`'s id, not WCS 150's: the catalog follows the
code, while the audience follows the handbook. The forecast needs the audience, so the
table above stands. Ticket 01 prints these id groups, with offered courses first, as
part of the review list.

### 3.2.3 Model v8 upgrade (ticket 10, Decision 23)

Ticket 02 landed v7 (`c05ff204`). The 2026-12-10 audit (`evidence/v7-audit-and-v8-benchmarks.md`)
identified evaluation/training leaks (`late_added` post-open sections kept in target frames and
evaluation, `days_listed` term-ID artifact, `SP2026` grade leak in masked Spring 2026), a
deterministic `SEEDS` no-op in `HistGradientBoostingClassifier`, parser/alias/reason bugs,
and 233 empty-slot probability jumps on Spring 2027 (where 47.1% of sections have single-year
Tier 1). Ticket 10 ships **Lean v8** (handbook signal `D` and `RF` are deferred past Spring 2027
so v8 has zero dependency on redesign 31/33):

- **Clean pre-registration evaluation & fixes:** exclude post-open sections
  (`first_seen >= opening - 1 min`) from target-term `t_cap`/`t_n`, backtest evaluation, and
  built forecasts. Keep late-added rows in training, which lowers mean Brier across both
  independent evaluations, and retain all past-term sections in history lookup tables. Use
  pre-opening `typ` and exclude `days_listed`, `late_added`, `p1_pool`, and
  `p1_pool_per_seat` from the model. Mask `exclude_history` terms in `with_grades` and
  compute grade publication dates beyond `SP2026`. Use the same cross-list lookup across
  rules, pools, and forecast output, and keep missing pools `NaN`. A
  `<n> year UG <SCHOOL> Undeclared` rule retains `year` (17 Spring 2027 rules).
- **Validated signals (`FEATS_CORE`):** per-slot `pool_step_*`, course/section capacity structure
  (`cap_share`, `is_tiny_cap` (`<= 5`), `course_min_type_cap`, `cap_vs_limiting`, `course_n_types`),
  EB (`k = 5`) & within-course relative instructor popularity (`eb_p_*`, `rel_cur_eb_p_*`), and
  4 slot-specific continuous fill-history columns per slot.
- **10-seed HGB, priority-aware damping & locked thresholds:** 10-seed HGB (`max_features=0.4`)
  with v7's logistic calibration and monotone smoothing. For non-permission PDF courses
  with known pools, cap an empty step of at most 24 hours at six percent of the remaining
  probability. When no eligible cohort has entered and `pool1 > 0`, also cap the cumulative
  probability at 0.05 within the same time window. The forecast JSON emits the locked
  Decision 8 `thresholds` and per-course `tiersDigest`.

### 3.2.2 Commands

- `seatwatch forecast backtest`: tests on each of Spring 2026 and Fall 2026, training on
  the other plus Fall 2025 (Decision 14), and prints the AUC and Brier table per slot (copy-history baseline and the
   model). The clean v8 comparison with the frozen grade-masked v7 predictions includes
   paired course-bootstrap intervals and `usually fills by` hit rates. The Spring 2026
   cross-term test excludes Spring 2026 history and grades from Fall 2026 training rows.
   The Fall 2026 test (Fall 2025 + Spring 2026 → Fall 2026) is already chronological. The
   chronological Spring test has one training term with no same-season history. Its AUC
   and Brier comparison is for reference. Per slot it also prints the calibration of the final
  predictions (bins with counts, including the bins around 0.25, 0.5 and 0.6), and the
  full rate of sections with no eligible demand ahead of the slot (§3.1 pools) next to
  their mean prediction. That is a check, not a model rule.
- `seatwatch forecast build --semester "Spring 2027"`: trains on the training terms of
  Decision 14 and writes `data/forecasts/<semester-slug>.json`
  (section 3.3). It refuses to overwrite an existing file unless given `--replace`.
  Next to it, it writes `data/forecasts/<semester-slug>.diagnostics.csv`: per section
  and slot, the raw, calibrated, pre-damped and final `p_full`, plus `history`
  (`instructor`/`course`/`equivalent`/`new`), `cap_change` and `list_changed`. Ticket 08
  scores the stages separately from it. Both files' sha256 are printed and frozen
  together.
- `seatwatch forecast show --semester … --school … --major … --year …
  [--course …]`: the `personal.py` table, read from the JSON (via ticket 03's read
  side). It lands in 03, since it needs the read side.

### 3.3 Forecast file

`data/forecasts/<semester-slug>.json`, written once per build:

```json
{
  "schemaVersion": 1,
  "semester": "Spring 2027",
  "builtAt": "2026-12-16T18:00:00+05:00",
  "model": "v8",
  "thresholds": {"1": [0.15, null], "2": [0.20, 0.70], "3": [0.20, 0.70], "fillsBy": 0.5},
  "slots": ["P1 Y3", "P1 Y2", "P1 Y1", "P2 Y4+", "P2 Y3", "P2 Y2", "P2 Y1", "P3"],
  "programs": {"SCAI": ["Computer Science", "..."], "SSH": ["..."]},
  "courses": {
    "CSCI 390": {
      "permission": false,
      "tiersDigest": "a1b2c3d4e5f6",
      "p1": [80, 70, 84, 186], "p2": [0, 0, 0, 186], "changed": false,
      "sections": {"1L": {"p": [0.01, 0.05, 0.20, 0.55, 0.60, 0.66, 0.70, 0.74],
                          "reasons": [{"code": "history", "term": "Spring 2026", "match": "instructor",
                                       "prof": "...", "fullBy": "P1 Y2"},
                                      {"code": "seats", "cap": 40, "prevCap": 50}]}}
    }
  }
}
```

No `tiers`: rounds come from `seatwatch.priorities` (redesign 28/29), which is refreshed during
registration; a frozen copy here would duplicate it and could contradict it (Decision 22).
`sections` maps a section code to `p` (`p_full` for each entry of `slots`, rounded to
2 dp) and `reasons` (§3.5). `p1` and `p2` are per-year eligible counts, Y1 to Y4+.
`tiersDigest` hashes the effective four-tier list and permission flag (sorted object
keys, compact UTF-8 JSON, first 12 hex digits of SHA-256). Resolve the priority PDF
course code before merging separately listed cross-list tiers. A missing PDF row
uses four empty tiers and `permission: false`.
`P1 Y4+` is absent because nothing is full when the first slot opens. `programs` is
the picker's list: per school, the census majors of that school plus the rule majors
resolved to it, sorted, without duplicates. Rule majors with no school go under
`"Other"`. Size budget: the blob stays under 250 KB raw for Spring 2027 (about 860
sections), checked by a test on the real build.

### 3.4 Verdicts (ticket 03, used by 04, 05, 06)

For a profile, course and section, with `p` the section's `p_full` at your slot:

Rows are checked top to bottom:

| Case | Verdict |
| --- | --- |
| section not in the forecast | no verdict (show nothing) |
| profile without school and major | no verdict; show `usually fills by` and `set your program for your slot` |
| course is `permission` for you | `permission only` |
| you are in no tier (`notListed`) | `not open to you` (no forecast) |
| course not in the priority list (`unknown`) | no verdict; show `usually fills by` |
| your slot is `P1 Y4+` | `likely open` |
| round 2 or 3 slot: `p < 0.2`; round 1 slot: `p < 0.15` | `likely open` (row above superseded, Decision 8) |
| otherwise, below the `likely full` cut | `risky` |
| round 2 or 3 slot, `p ≥ 0.70` (round 1 has no `likely full`) | `likely full` |

**Usually fills by** (per section, profile-free): the first slot whose `p_full ≥ 0.5`,
else `usually has seats`. Percentages are never shown (Decision 2).

**Live state wins.** Once your slot has opened, or the section is full right now, show
the live state the redesign already shows, not a verdict. On the site, "opened" uses
the browser clock (like the redesign's countdowns) and "full now" uses the build's latest
snapshot. In the bot, both use the server clock and the catalog. After your slot opens,
the per-course Your slot KPI shows the redesign's wording (`open now`, `opened Tue
15:00`) and no verdict. Verdicts are only for slots
that haven't opened yet. Every place that shows a verdict also shows, once per page or
message, `Forecast from {builtAt as "16 Dec"}`, linking (site) to an explanation box
(redesign ticket 30).

The same rules exist twice: in Python (`src/seatwatch/forecast/read.py`) and in JS
(`frontend/src/model/forecast.mjs`). One shared vector file,
`tests/fixtures/forecast/verdict_cases.json` (profile, course entry, slot open/closed,
live full → expected round, slot and verdict, at least 25 cases including every row
above, `year` 5, an undeclared rule, a comma-split major and a missing section), is run
by both `pytest` and `node --test`. That keeps the two in step.

### 3.5 Reasons ("why this verdict")

Each verdict comes with up to three short reasons. They are **facts the model uses**,
taken from its inputs, not per-prediction model attributions (Decision 16). Ticket 02
writes them into the JSON as codes with numbers. Ticket 03 turns them into words, in
Python and JS, through the shared vector file. The kinds, in display order:

| Code | Fields | Words (example) | When |
| --- | --- | --- | --- |
| `history` | `term`, `match` (`instructor`/`course`), `prof`, `fullBy` (slot or null), `as` (predecessor course code, only from §3.2.1) | `Last Spring with Rybakova: full by P1 Y2` / `Last Spring (other professor): seats left through P3` / `Last Spring as WCS 150 (other professor): full by P2 Y4+` | matching history, preferring the same season |
| `new` | `level`, `dept` | `New course: estimated from similar CSCI 300-level courses, so less certain` | no history at all |
| `seats` | `cap`, `prevCap` | `40 seats, down from 50 last Spring` | the change is at least 10% |
| `demand` | `p1`, `p2` (per-year counts, as §3.1's `p1_y*`/`p2_y*`) | `About 420 students with earlier priority register before your slot, for 40 seats` / `No earlier priority group before your slot` | profile has a slot after `P1 Y4+` and `tiersChanged` is not true: show count when sum ahead > 0, or zero-ahead wording when sum ahead == 0 and `sum(p1) > 0` |
| `priority` | `changed` | `Priority list changed since last Spring` | `list_changed` |
| `popular` | `prof`, `share` | `Rybakova's sections usually fill in round 1` | the instructor has at least two prior sections and at least half were full by `P2 Y4+` |

Show `history` or `new` first, then the rest in table order, three at most (two in the
bot). `demand` depends on the reader's slot, so it is computed at read time from the
course's counts. The others are per section and profile-free. Course-level fields
(`p1`, `p2`, `changed`) sit on the course entry, section-level ones on the section.
Wording lives only in `read.py` and `forecast.mjs`.

### 3.6 Live re-forecast (ticket 09)

During registration, 30 minutes after each slot opening, the forecast for every later slot is updated
from the live state. The research measured this once (live state when round 2 opens):
round-2 AUC 0.95–0.98 and P3 0.85–0.93, against about 0.82 and 0.77–0.80 before
registration. Part of that is trivial (full stays full), but it is what a P2 or P3
student needs.

- **Model.** For each pair (opened slot `s`, later slot `t`), a logistic regression on
  the frozen forecast's logit `p_t` plus the research's live features 30 minutes after `s` opens
  (`estimator2.py` `LIVE`: `l_fill`, `l_gain`, `l_cap_change`, `l_full`, `l_sib_full`,
  `l_course_fill`), from the state 30 minutes **after** `s`'s time
  (ticket 09 item 1). Trained on the laptop
  by `forecast build` on the same training terms, one row per section and pair.
  Logistic because the VM must not run sklearn (§2): the coefficients go into the
  forecast JSON (`live: {"<s>": {"<t>": [b0, b1, …]}}`) and inference is plain Python.
  A pair ships only if it beats the frozen forecast for `t` (AUC and Brier) in both
  backtest directions; other pairs keep the frozen `p`. `backtest` prints the table
  per pair, plus the research's HGB live update at P2 Y4+ for comparison.
- **Running it.** `seatwatch forecast live --semester …` (plain Python, read side
  only) computes the live `p` for every section and unopened slot from the semester's
  SQLite DB and writes `data/forecasts/<slug>.live.json` (`asOf` slot and snapshot time,
  `p` per section for the later slots). It also copies each version to
  `data/forecasts/live/<slug>/<asOf>.json` with its sha256 for ticket 08. The
  scheduler runs it 30 minutes after each slot opening, from its heavy-work queue
  ([staggering spec](../stagger-runtime-work.md)). It changes data, not code, so it runs during the
  freeze. No model is retrained (Decision 10).
- **Reading it.** `read.py` and `forecast.mjs` use the live `p` for a slot when a live
  file exists for the semester, else the frozen one. The site build publishes it as a
  second small content-addressed blob (`forecastLive`, inside `MANIFEST_VERSION = 3`).
  The bot reads the file. Verdicts, thresholds and "live state wins" (§3.4) are
  unchanged; `Forecast from …` reads `Updated {asOf snapshot time}` when live. One new
  reason, first in order when present: `live` (`fill`, `sibFull`): `Now 85% full;
  2 of 3 sections full`.
- Sections added after the build have no frozen `p`, so no live `p` either.

## 4. Website (ticket 03; the pages are redesign tickets 29 and 30)

**2026-12-09: the page part below (ticket 04) is replaced** by `docs/plans/website-redesign-spec/` §14 and its
tickets 29 (profile = year + major in one dialog, per-course slot from the priority list
with per-course overrides, "Can I register?" panel) and 30 (verdicts in that panel, the
sections table, the Courses column and filter, Watching). The verdict rules, reasons and
explanation box copy below still apply; the picker, storage keys and placement are the
redesign's. Ticket 03's blob paragraph is unchanged.

Ticket 03 publishes the forecast. When `data/forecasts/<slug>.json` exists for a
published semester, the site build copies it, content-addressed, as a `forecast` blob,
and the manifest references it per semester (`MANIFEST_VERSION = 3`). With no file,
the manifest has no reference and the pages show no forecast UI. Older terms and any
term without a build are like this, and that is a normal state, not a fallback.

Ticket 04 adds to the redesigned pages:

- **Your program.** The redesign's `Pick your year` control (its §3, localStorage
  `seatwatch.year`) gains two optional selects, school and major, from the forecast's
  `programs`, saved as `seatwatch.program` (`{"school": "SCAI", "major": "Computer
  Science"}`) via `safeStorage.mjs`. Without a program there is no per-course slot or
  verdict (§3.4). The redesign's "Your slots" (its §3) stays year-based for the
  header strip. Per-course "your slot" uses the rules above.
- **Course page** (redesign §7.1):
  - the **Your slot** KPI shows the per-course slot (`P2 Y3 · Wed 11:00`), or
    `Permission only`;
  - the **sections table** gets an `At your slot` column with the verdict as a tag
    (`likely open` / `risky` / `likely full`) and, under it, `usually fills by P1 Y2`;
  - the **heatmap answer panel** adds one line: `This term: {verdict} at {your slot}`.
  - **Why**: each verdict tag is the summary of a `<details>` (or the row's existing
    disclosure pattern if redesign 06 has one) listing §3.5's reasons. On the courses
    page, the reasons of the best section.
- **Courses page** (redesign §7.2): an `At your slot` column with the course's best
  verdict among sections of its **limiting type** (redesign §3), sortable, and a filter
  `Likely open at my slot`. Permission-only courses and courses with no verdict show
  `permission only` or blank, and the filter hides them.
- **Phone** (redesign §7.1 phone): no new column. The verdict tag sits under the seats
  cell of each section row.
- **Explanation box**: a `<details>` under the first forecast mention, "How the
  forecast works": built from past terms' registration at the same slots, matched by
  professor; the priority lists; and class sizes. `Likely open` stays open about 9 times
  in 10; `risky` fills roughly half the time; `likely full` fills at least 3 times in 4.
  Round 1 caps at `risky` because a few courses shift timing across terms — check
  `usually fills by` to see whether a course is often full before your slot opens.
  Pre-registration forecasts are frozen on build day (while your slot updates hourly
  from the registrar's priority list) and don't know about seats added or sections opened
  after the build date.
- States: no forecast for the term → nothing is shown; profile without year → `Pick
  your year`, as the redesign does; `before` and `live` show verdicts for unopened
  slots; `ended` shows none.

## 5. Bot and Mini App (tickets 05, 06)

Ticket 05, Python only:

- **Profile table** in the bot DB (`subscriptions/store.py`), next to `bot_user`:
  `bot_profile(telegram_user_id INTEGER PRIMARY KEY REFERENCES bot_user, school TEXT,
  major TEXT, year INTEGER NOT NULL, updated_at TEXT NOT NULL)`, created with
  `CREATE TABLE IF NOT EXISTS` in the same schema script, `user_version` 2. Bot state
  stays out of enrollment DBs (AGENTS.md).
- **`/profile`**: inline keyboards for year (`Y1 Y2 Y3 Y4+`), school, then major (from
  the active semester's forecast `programs`; paged when long; `Skip` allowed for school
  and major). `/profile` with a profile shows it, with `Change` and `Clear`.
- **Verdict lines**: the `/watch` confirmation and each `/watches` entry, while their
  semester has a forecast and the section's slot hasn't opened, add `Your slot: P1 Y3 ·
  Tue 22 Dec 11:00 — likely open` (`usually fills by P1 Y2` for sections), followed by
  up to two §3.5 reasons as `· {reason}` lines. With no
  profile: `Set /profile to see your slot`. Built in a new function next to
  `render_personal_digest` (`formatting.py:10`). The channel reports don't change.
- **Mini App API** (`subscriptions/miniapp.py`): `GET /miniapp/profile` and `PUT
  /miniapp/profile` (same `initData` auth, `miniapp.py:44`), and each watch in `GET
  /miniapp/watches` carries `verdict`, `slot`, `fillsBy` (null when not applicable).

Ticket 06 (after redesign ticket 10): the Mini App's Watching section shows each watch's
verdict tag, slot and reasons (as on the site). Its `Pick your year` control edits the bot profile through the
API, so the site picker and `/profile` stay one profile inside Telegram. The web
(non-Telegram) site keeps localStorage.

## 6. Build order

Today is Sun 6 Dec 2026. Spring 2027 P1 Y4+ opens **Tue 22 Dec 09:00**. The redesign
targets: A Thu 10 Dec, B Mon 14 Dec, C Wed 16 Dec, cutover Thu 17 Dec (fallback Fri 18
Dec 12:00), freeze Sat 19 Dec – Sat 23 Jan (owner, Decision 1: everything before
22 Dec).

| Milestone | Tickets | Target | Leaves |
| --- | --- | --- | --- |
| E1 | 01 → 02 | Wed 9 Dec | `seatwatch forecast backtest` and `build` work locally (v7 landed) |
| E1b | 02 → 10 | Fri 11 Dec | Lean v8 model, bug fixes, empty-step damping, locked Decision 8 thresholds + `tiersDigest`, Spring 2027 rebuilt as v8 |
| E2 | (02, redesign 04) → 03 → 05 | Mon 14 Dec | Forecast blob in the local site build (manifest v3); `seatwatch forecast show`; bot `/profile` and verdict lines, tested locally |
| E3 | redesign 30 (needs 03 and redesign 29); (redesign 30, 05) → 06 | Wed 16 Dec, with redesign C | Verdicts on course and courses pages and in the Mini App; `make check` and `make test-browser` green |
| E2b | (10, 03, [staggering](../stagger-runtime-work.md) slice 1) → 09 | Tue 15 Dec | `forecast live` trained on out-of-fold damped v8 `p_t`; read side and blob use it |
| Cutover | 07, inside redesign 13 | Thu 17 Dec | Data-only v8 rebuild on Wed 16 Dec (fallback: ticket 10 build); live |
| Score | 08 | from Fri 25 Dec | `evidence/scoring.md` |

E1 runs side by side with redesign milestone A: it touches only `src/seatwatch/forecast/`,
`main.py`, `pyproject.toml`, `uv.lock`, `Makefile` (bootstrap), `.github/workflows/ci.yml`
and tests, and imports the redesign's `seatwatch.priorities` (ticket 28), so 28 lands
before 01's parsing step. E3 order on Wed 16 Dec: redesign 29 → redesign 30 → 06.
06 edits pages and smoke tests that redesign 30 also edits, so they never run side by side.
Redesign 12 must keep the forecast reference in `static_manifest.py` and the forecast
glossary in `docs/architecture.md`. E3 is the tightest point of both specs. If redesign
10 slips, drop 09 first, then 06, then redesign 30. 05 can start
as soon as 03 lands, independent of the redesign's pages.

**Safe stopping points.** After E1 the owner has a working local tool (the main research
value). After E2 everything is local and nothing is deployed. If E3 isn't green by the
end of Wed 16 Dec, the redesign cuts over without the forecast: 07 then ships nothing
but may still build the frozen file for scoring. Resume after 23 Jan for Fall 2027
registration (August 2027). Nothing has to be rolled back.

## 7. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | When | Everything (site, bot, Mini App) before Spring 2027 registration, 22 Dec. **Owner, 2026-12-06** |
| 2 | How the forecast is shown | Words for the reader's slot (`likely open` / `risky` / `likely full`) plus `usually fills by <slot>`; no percentages. **Owner, 2026-12-06** |
| 3 | Where "my slot" comes from | Site picker (year + optional school and major, localStorage) and a bot `/profile` in the bot DB. **Owner, 2026-12-06** |
| 4 | Where training runs | *Assumed*. On the owner's laptop, with a `forecast` uv group. The VM's units are memory-capped (bot 200M/300M, scheduler 300M/400M, site build 600M; `docs/operations.md` budget table) and have no sklearn. Only the JSON goes to the VM. |
| 5 | Where the forecast file lives | *Assumed*. `data/forecasts/<slug>.json`: untracked like other runtime data, read by both the site build and the bot on the VM. Copied to the VM by the owner (ticket 07). |
| 6 | Priority tiers = rounds | **Owner, 2026-12-09**: tier n registers in round n, and a student in no tier can't register the course (`notListed`). *Assumed*: a course not in the PDF is `unknown`. If the owner learns otherwise, only `read.py`/`forecast.mjs` and their shared vectors change. |
| 7 | Features to port | Superseded by Decisions 21 & 23. Ticket 02 restored the four grade features; ticket 10 (Lean v8) adds `FEATS_CORE` (handbook signal `D` deferred past Spring 2027). |
| 8 | Verdict thresholds | **Owner, 2026-12-09** ("you can change verdict thresholds if it will benefit the project"). Ticket 10 locked the thresholds on clean Lean v8 predictions. On each evaluation, likely-open false reassurance is ≤ 10% and likely-full precision is ≥ 75%, pooled and in each evaluated round group. The grid maximizes definite verdicts while checking the full rate immediately below the likely-open cutoff. **Round 1: likely open below 0.15, no likely full. Rounds 2–3: likely open below 0.20, likely full from 0.70. Usually fills by: 0.5.** The threshold grid and verdict table are in ticket 10. Ticket 08 checks the locked thresholds on Spring 2027. |
| 9 | Live state vs forecast | *Assumed*. Live wins once your slot opened or the section is full now. A forecast is only about the future. |
| 10 | Final forecast date | *Assumed*. Built Wed 16 Dec evening from the latest registrar data (sections added since 6 Dec included), shipped at cutover on 17 Dec, then frozen with the hashes of the JSON and its diagnostics CSV in `evidence/frozen.md`. The v1–v5 research files stay as they are. No rebuilds during the freeze. Sections added after the build show no verdict. |
| 11 | Live re-forecast during registration | **Owner, 2026-12-07**: in scope for Spring 2027 ("you can move them back from freeze"). Logistic per slot pair, coefficients trained on the laptop, inference on the VM in plain Python, run by the scheduler 30 minutes after each slot opening (§3.6; was a timer at the opening until 2026-12-11). It is data, not a code change, so it runs during the freeze. It is the first thing dropped if E2/E3 slip; the frozen forecast works without it. |
| 12 | Redesign's "Your slots" | Superseded 2026-12-09 by the redesign's round 3: one profile (`seatwatch.profile`: year, school, major) set in the strip; the strip highlights your year's slots, and per-course slots come from the priority rules with overrides (redesign tickets 29, 30). |
| 13 | Past terms not in settings | *Assumed*. Spring 2025's slots live in `forecast/past_slots.py`, used only by the forecast. Adding Spring 2025 to `settings.toml` would make the scheduler and site treat it as a configured semester. |
| 14 | Training rows | **Owner, 2026-12-06** (v5). Train on the labels of every complete regular term that has an earlier regular term to draw history from: Fall 2025, Spring 2026 and Fall 2026 for Spring 2027. Spring 2025 is history only (nothing before it; the 2024 DBs are fixtures). Adding Fall 2025 lifted mean AUC .851 -> .860 (Fall 2026 test) and .852 -> .866 (Spring 2026 test), Brier lower in both (`evidence/research.md`, "More training terms"). The backtest tests on each of Spring 2026 and Fall 2026 with the other plus Fall 2025 as training. |
| 15 | Profile without a program | *Assumed*. No per-course slot or verdict, only `usually fills by` and a prompt. Most rules name a school, so a year alone would put almost every course in P3, which is wrong. |
| 16 | Reasons | *Assumed*. Facts from the model's inputs (history, seats, demand ahead, priority change, professor), not SHAP-style attributions. Attributions over a seed-averaged, calibrated, monotone-smoothed ensemble are noisy and hard to word. Facts are true whatever the model weighs, and the reader can check them. The order is fixed (§3.5). |
| 17 | v6 | **Owner, 2026-12-07**: "it is fine to produce v6". v6 = v5 + calibration fit on the same seed-averaged model + course equivalents and section-type aliases (§3.2, §3.2.1). The equivalents and aliases are data corrections and always ship. The calibration change ships unless the backtest's mean Brier gets worse in both directions or mean AUC drops by more than 0.01 in either; if it doesn't ship, v6 is v5 + equivalents and ticket 02 says so. No further tuning: the binding limit is three independent training terms, not the model. |
| 19 | Point-in-time priority lists | *Assumed* from file dates, 2026-12-07. Registrar PDFs downloaded later show the system's current state, not what applied at registration. Fall 2025's 6 Dec 2026 copy differs from its 31 Jul 2025 copy in 76 of ~420 courses' priority lists (47 in the 1st tier), plus 62 courses added and 13 gone. The Spring 2025 copy downloaded 7 Dec 2026 differs from the 2 Dec 2024 one in 94 lists. Using later copies gives the training rows lists the students didn't have, while Spring 2027 gets the real pre-registration list: a train/serve mismatch. Each term uses its last copy created before its first slot (by `pdfinfo` CreationDate, checked by ticket 01). Spring 2026 has none; its list is the 6 Dec 2026 copy, and ticket 01 records that. |
| 18 | Unknown predecessors | **Owner, 2026-12-07**: "you can use handbooks to establish other course equivalents". Rows come from the handbooks or the owner; a course whose predecessor isn't established gets `None` (new) rather than a guess. `WCS 150/ASC 100` is English for Academic Purposes (2026 handbook), so it has no pre-Fall 2026 predecessor. Its verdicts come from the department × level prior and say "less certain" (§3.5 `new`). |
| 21 | Tuning | **Owner, 2026-12-09**: "you can tune for this. aim to get the highest model accuracy" (lifts Decision 17's "no further tuning"). Ticket 02 tried 21 configurations under a keep rule (mean Brier better in both cross-term directions, chronological row not worse). Kept: smoothing before per-slot logistic calibration, then variance-weighted smoothing = **v7**; gains small (bootstrap intervals include 0). The Spring backtest now masks Spring 2026 outcomes from Fall 2026's history features. Grade features are back (Decision 7's fallback triggered at the v5 step). |
| 22 | Forecast file without tiers | *Assumed* (lead, 2026-12-09). The JSON omits `tiers`; rounds come from `seatwatch.priorities`. Brings the Spring 2027 file to ~200 KB (budget 250 KB). |
| 20 | Requisite features from unparsed text | *Assumed*, after the owner asked (2026-12-09) whether unparsed requisites mislead. They never reach a reader: the forecast uses them only as features. But `n_prereq` and `max_prereq_level` misread `OR` lists, so v6 drops them unless the backtest shows they carry signal (§3.2). Parsing the AND/OR logic is not attempted: there is no grouping in the text to parse. |
| 23 | Lean Model v8 (no `D` / RF) | **Owner, 2026-12-10** (accepted cross-family review recommendation after `evidence/v7-audit-and-v8-benchmarks.md`). Ticket 10 ships **Lean v8**: exclude post-open sections (`first_seen >= opening - 1 min`) from target `t_cap`/`t_n`, evaluation, and built output (test keeping vs dropping late rows in training without the flags; keep all past rows in history), use pre-opening `typ`, drop `days_listed`/`late_added`/`p1_pool*`, mask `SP2026` grades + deterministic publication dates, add `FEATS_CORE` (`k=5` EB, `is_tiny_cap <= 5`), 10-seed HGB (`max_features=0.4`), guarded (`pool1 > 0`) empty-step damping (`{0.05, 0.06}` flat vs proportional ablated in ticket 10), unified cross-list aliases + `NaN`-preserving `pool_ahead_*`, `rules.py` Undeclared `year` fix (17 rules), and `o_only`/`popular` reason fixes. Handbook signal `D` (failed Decision 21's both-directions keep rule) and `RF` (marginal `0.0001–0.0004`) are **dropped from v8** and deferred until after Spring 2027; redesign 31 & 33 may still emit cheap `plans/<year>.csv` files off v8's critical path under `Fall X → Spring X+1 → Summer X+1`. |
| 24 | Locked thresholds, `tiersDigest` & site presentation | **Owner, 2026-12-10** (cross-family review). Lock both the Lean v8 model and Decision 8 `VERDICT_THRESHOLDS` in **ticket 10** (Dec 16 build in ticket 07 is a data-only refresh with fallback to ticket 10's build). `forecast build` writes **required** `"thresholds"` (no fallback in `read.py`/`forecast.mjs`) and per-course `"tiersDigest"` in `data/forecasts/<slug>.json`; Python site build compares `tiersDigest` against `latest.json` and emits boolean `tiersChanged` (when true, show stale-priorities note and suppress frozen `demand`). Site presentation in redesign 30 & estimator 03: (1) one prominent verdict label in "Can I register?" (no `Likely yes` + `likely open` duplication); (2) two-state `fills by` phrasing (`often full by the time your slot opens` when `fillsBy <= your_slot` vs `usually still open at your slot, fills later`, plus `usually has seats`); (3) multi-section spread counting sections at the **best** verdict over forecasted non-full limiting-type sections; (4) positive zero-ahead `demand` reason when `ahead == 0`, `sum(p1) > 0`, and `!tiersChanged`; (5) plain-English label meanings & freshness note in "How the forecast works". |

## 8. Out of scope

- Fill speed in minutes ("gone in 1 vs 3 vs 5 minutes"): the data can't support it until
  snapshots run fast through the registrar's hang (section 10).
- Predicting seats added later or sections reopening: not predictable (AUC 0.40–0.68).
- Percentages anywhere (Decision 2).
- Training or installing sklearn on the VM (Decision 4).
- Summer terms.
- Channel report changes.
- Moving `output/estimator/` into the repo. Ticket 02 ports what the product needs; the
  research scripts stay where they are as a record.

## 9. Acceptance criteria

1. At the v5 step, `uv run --group forecast seatwatch forecast backtest` prints, for
   test terms Fall 2026 and Spring 2026, calibrated AUC per slot within 0.01 of the v5
   row in `evidence/research.md` (or higher), and beats copy-history in every slot. It
   prints the point-in-time step's table next to it (no gate). At v6, the same command
   prints v6 against the point-in-time run (identical data), with Decision 17's keep
   rule applied and recorded, plus the chronological Fall 2025 → Spring 2026
   row, the per-slot reliability bins and the no-demand-ahead check.
2. `seatwatch forecast build --semester "Spring 2027"` writes a JSON that passes its
   schema test. Its `p_full` agrees with `output/estimator/bt/forecast_spring_2027_v5.csv`
   on matching sections with Spearman ≥ 0.9 in every slot (P1 Y3: ≥ 0.8, since ticket 01's major aliases give PLS 4xx seminars real pools; ticket 02 Comments) (test in ticket 02, skipped
   when `data/` is absent). The build also writes the diagnostics CSV (§3.2.2), and
   for Spring 2027 every `WCS 210/ASC 200` section's history is `equivalent` (`WCS
   150`), `WCS 150/ASC 100`'s is `course` (from Fall 2026) or `new`, and `PHYS 162`'s `PLB` labs have `instructor` or `course` history.
3. A fresh `uv sync --locked --group dev` (no `forecast` group) installs no sklearn
   or pandas (pdfplumber is a main dependency since redesign 28). `seatwatch --help`, `seatwatch forecast --help` and the
   `--help` of every subcommand exit 0. `ty check` and `pytest` pass in that
   environment (forecast tests that need the group skip).
4. The shared verdict vectors pass in both `pytest` and `node --test`.
5. For the profile SCAI / Computer Science / Y3, `seatwatch forecast show` gives the same
   slot per course as `output/estimator/bt/personal.py` with the same inputs, except where
   §3.1's comma fix, cross-list union or permission rule changes it (each listed in
   ticket 03's Comments).
6. With a forecast file present, the generated site's manifest references a `forecast`
   blob for that semester. Without it, there is none and the course page shows no
   `At your slot` column (browser smoke test).
7. On the course page, with year Y3 and program SCAI / Computer Science saved, a section
   whose fixture `p_full` at the reader's slot (a round-2 or round-3 slot) is 0.8 shows `likely full` and `usually
   fills by …`. After the fixture's live state makes it full, it shows the redesign's
   full state and no verdict (browser test, fixture data).
8. The courses page `Likely open at my slot` filter hides courses whose best verdict
   isn't `likely open` (browser test).
9. In the bot, `/profile` stores year, school and major; `/watches` then shows the
   verdict line; `Clear` removes the profile row (tests with a temporary bot DB).
10. `GET`/`PUT /miniapp/profile` reject bad `initData` and round-trip a profile;
    `GET /miniapp/watches` entries carry `verdict`, `slot`, `fillsBy` (tests).
11. In the Mini App, changing the year in the picker changes the bot profile (API test)
    and the watch verdicts.
12. `evidence/scoring.md` (ticket 08) reports, for every frozen Spring 2027 forecast
    (v1–v5, v7 if archived, and the shipped v8) against real labels on pre-registration sections
    (`late_added == 0`, with late-added reported separately), with each file's hash checked first:
    per slot AUC, Brier, Brier skill against the training-term base rate and against
    copy-history, log loss, calibration intercept and slope, and reliability bins with
    counts and course-bootstrap intervals; for the shipped forecast also the verdict table per slot
    (false reassurance, the open rate among `likely full`, each verdict's coverage), the raw,
    calibrated, pre-damped and final stages, and the breakdowns of ticket 08.
13. For a fixture section with instructor history, a 20% seat cut and a profile with a
    slot, the site's Why list and the bot line show `history`, `seats` and `demand`
    reasons in §3.5's order and wording (shared vectors, browser test, bot test).
14. `forecast backtest` prints the live table per (opened slot, later slot) pair with
    the ship decision per pair; `forecast live` on a fixture DB writes the live file and
    its archive copy; with it present, the shared verdict vectors' live cases pass in
    both `pytest` and `node --test` (live `p` used, `live` reason first, `Updated …`).
15. Ticket 10 (Lean v8): on clean pre-registration backtests (`first_seen < opening - 1 min`,
    `SP2026` grades masked), `uv run --group forecast seatwatch forecast backtest` beats
    **grade-masked shipped v7** (`0.1342` Fall / `0.1386` Spring) on both independent test terms
    (Fall 2026 and Spring 2026 masked) in Brier and AUC, prints 2,000-draw course-bootstrap
    intervals (Chronological reported only, not gated), locks Decision 8 `VERDICT_THRESHOLDS`
    passing FR `<= 10%` and precision `>= 75%` (with boundary-band check), and passes Spring 2027
    sanity (`KAZ 313 2S` `P1 Y1 <= 0.05`, `KAZ 201 2L` empty-run climb `<= 0.36`, required
    `thresholds` + per-course `tiersDigest`, JSON `< 250 KB`).

## 10. Later: suggestions not in this spec

Worth doing after Spring 2027, in rough order of value:

1. **Poll fast through the registrar hang.** The first snapshot after a slot opens comes
   80–300 s late in every term, and Fall 2026 polled every 5 minutes. Polling every
   ~15 s for the first 10 minutes after each slot would give fill-speed labels in
   minutes ("gone in 1 vs 3 vs 5 minutes"). There is already an open task card for this.
2. **nuspace planned-course counts** ("added to schedule"). Possibly the best
   pre-registration demand signal, but it needs dated snapshots for at least two
   past terms at the same lead time (e.g. 7 days before the first slot), by course and
   ideally by student year. Start saving snapshots now; test once two terms exist.
   Cohort-matched handbook planned demand × census did add fill signal in v8 once combined with
   per-slot `pool_ahead` and capacity ratios (`evidence/v7-audit-and-v8-benchmarks.md`), so
   nuspace schedule-add counts remain worth testing once two terms exist.
3. **Old end-of-term history for Fall terms.** The Fall 2023 and Fall 2024 XLS files
   lifted the Fall 2026 backtest (+.001 to +.012 AUC) but not Spring
   (`evidence/research.md`, "Five more signals"). Retest for Fall 2027.
4. **Retrain each term.** After Spring 2027 there are four training terms instead of three, so the backtest gets less noisy and new features can be tested more fairly.
5. **Watch counts as demand.** How many bot users watch a section before registration
   is a direct demand signal. It needs the owner's approval to read the production bot
   DB, and enough users.
6. **Confirm tiers = rounds** with the registrar (Decision 6).
7. **Stop smoke seeding from writing into real `data/`** (`scripts/seed_smoke_data.py`
   defaults to the real data dir; it planted a fake 2026-07-29 snapshot). There is an
   open task card.
8. **Refit calibration across terms.** After Spring 2027 is scored there are two
   forward tests of the shipped model (Fall 2026's backtest and Spring 2027). Only then
   is a recalibrator fit on one term's out-of-time predictions and tested on another
   worth trying. Until then, out-of-fold calibration within the training terms stays.

## 11. Verification

- `make check-fast` and `make check` (offline).
- `uv run --group forecast pytest tests/forecast` (fixtures only).
- `node --test frontend/test/forecast.test.mjs`.
- `make test-browser` for 04 and 06.
- With `data/` present (owner's laptop): `uv run --group forecast seatwatch forecast
  backtest` (~5 min) and criterion 2's test.

## Comments

- 2026-12-06: written after the research ended (owner: "if there are no further signals
  from the data, i think we are done"). Decisions 1–3 from the owner's answers on
  2026-12-06.
- 2026-12-06: spec review fixes: Spring 2025 slots (Decision 13), CI sync of the
  `forecast` group, blob pruning, `Y4+` naming, cross-listed courses, the research's major
  matching, the extra priority features, training rows (14), profile without a program
  (15), courses-page and phone states, E3 ordering with redesign 10 and 12.
- 2026-12-06: owner asked whether the site and bot can explain the score. Added §3.5
  reasons, Decision 16 and criterion 13. Tickets 02–06 updated.
- 2026-12-07: reviewed an outside set of calibration recommendations against the code
  (`evidence/research.md`, "Calibration review"). Adopted: the calibration fix, the
  chronological backtest row, reliability bins, the no-demand-ahead check, raw/calibrated/
  final diagnostics, and ticket 08's wider scoring. Not adopted: six-way calibrator
  comparison, recalibrating on another term's out-of-time predictions (moved to §10),
  soft smoothing. Owner: WCS was renamed ASC, ASC 200 ≡ WCS 150 for handbooks → §3.2.1,
  Decisions 17 and 18, model v6.
- 2026-12-07: owner moved the live re-forecast into scope (Decision 11): §3.6, ticket
  09, milestone E2b, criterion 14. nuspace counts stay later (§10 item 2): no past
  snapshots exist.
- 2026-12-07: rechecked against the owner's newly downloaded priority PDFs (Spring 2025 to
  Summer 2026). They are regenerations of the live system (created 7 Dec 2026), so
  they are not used for features (Decision 19). Their catalog ids confirmed the ASC
  table and found the `ECON 220/SMG 200` order flip. The earlier Downloads copies give
  point-in-time lists for Fall 2025 and Fall 2026.
- 2026-12-07: equivalents from the 2019–2026 handbooks (owner). Added ASC 300/301/201/202
  rows, settled `WCS 150/ASC 100` as English for Academic Purposes, and found the
  Fall 2026 section-type change (lab `B` split into `PLB`/`CHLB`/`CLB`, upper case),
  fixed by type aliases in v6.
- 2026-12-09: aligned with the website redesign's round 3 (owner asked for matching
  edits). Ticket 04 is wontfix, replaced by redesign 29 (profile, per-course slot,
  overrides) and 30 (verdicts, prominent "Can I register?" panel). Ticket 01 imports the
  redesign's ticket-28 parser (`seatwatch.priorities`) instead of writing one. pdfplumber
  becomes a main dependency (the VM refreshes priority lists hourly during registration).
  `MANIFEST_VERSION` order: 03 keeps 3, redesign 29 takes 4 (swap if 29 lands first). Owner:
  a student in no tier can't register (Decision 6, §3.1, §3.4 `not open to you`); a course
  missing from the PDF is `unknown`, not round 1. Requisites stay forecast-only inputs; the
  site doesn't show them.
- 2026-12-09: owner: there is never a 4th round, so the PDF's 4th priority column counts
  as tier 3 (§3.1). Owner asked whether the forecast's use of unparsed requisite text
  misleads: it is never shown, but `n_prereq` and `max_prereq_level` treat `OR`
  alternatives as separate requirements, so v6 tests dropping them (§3.2, Decision 20,
  ticket 02).
- 2026-12-09: implementation run (lead): redesign 28, tickets 01 and 02 landed. Owner allowed tuning
  and threshold changes: model v7 (Decision 21), per-round thresholds (Decision 8), no `tiers` in
  the forecast file (Decision 22). 01's 95% pool-parity gate replaced by recorded causes (ticket 01
  Comments). Known: the masked Spring 2026 backtest still gives Fall 2026 training rows Spring 2026
  grades (published 2026-07-30), a small leak (ticket 02 review). Owner: "finish only 02"; 03, 05,
  09 not started.
- 2026-12-10: v7 review, Spring 2027 priority audit, and all-data signal hunt (`evidence/v7-audit-and-v8-benchmarks.md`).
  Added ticket 10 (v8, milestone E1b) and Decision 23. Unified handbook study-plan extraction
  (`src/seatwatch/handbooks/plans/<year>.csv`, academic year `Fall X → Spring X+1 → Summer X+1`)
  into redesign tickets 31 and 33 so each handbook PDF is parsed/OCR'd once for both site tags
  and estimator demand. Cleaned up stale references in tickets 03, 07, 08, 09, redesign 30, and
  `PROGRESS.md`.
- 2026-12-10 (cross-family review by Claude Opus 5.5, accepted by owner): simplified ticket 10 to
  **Lean v8** (dropped handbook signal `D` and `RF` from v8; took `31`/`33` off v8's critical
  path), locked thresholds at ticket 10 (Dec 16 = data-only rebuild with fallback), gated against
  grade-masked shipped v7 on the two independent test terms (Chrono reported only), made JSON
  `thresholds` required with per-course `tiersDigest` -> `tiersChanged` flag, unified
  `MANIFEST_VERSION = 3` across 03/09/29/32, fixed `fills by` two-state wording and multi-section
  spread definition, required out-of-fold damped `p_t` in ticket 09, and extended cross-list alias
  + `NaN` pool fixes across `pools.py`/`build.py`.
