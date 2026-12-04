# Registration estimator: spec

Status: ready-for-agent. Tickets 01–06 and 08 are ready. 07 (production) is ready-for-human
and is folded into the website redesign's cutover. 08 can only run after Spring 2027
round 3 (24 Dec 2026) has data.
Source: owner request 2026-12-05: an estimator that answers "will I be able to register
this course, will it fill very quickly, quickly or slowly, might it be dropped later".
Research ran 2026-12-05 to 06 in this conversation. Its record is `evidence/research.md`,
and its scripts and frozen forecasts are in `output/estimator/` (untracked). Owner,
2026-12-06: "if there are no further signals from the data, i think we are done ...
save our progress and input your suggestions on other things + integrate it into
website / bot".
Checked: jj change `rpwuotqwqrtp` (git `d81e7aac`, parent `de29e69a`, main), with the
uncommitted website redesign spec and the owner's uncommitted
`instructor_normalization.py` edits (leave them alone). The website redesign
(`docs/plans/website-redesign-spec/`) is specified but **not built yet**. This spec's
site tickets build on its pages, so they wait for them. Not checked: how the redesign's
pages will look in code (they don't exist yet), and the registrar's meaning of the
priority tiers (Decision 6).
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
are frozen with hashes for scoring after registration. What's missing:

| Item | Today | Ticket |
| --- | --- | --- |
| Priority lists as structured rules ("who registers in which round") | `output/estimator/bt/prio.py` writes free text | 01 |
| Eligible pools from census headcount | `output/estimator/bt/cohort_signal.py` | 01 |
| Model, backtest and forecast build as a repo command | `output/estimator/bt/estimator2.py`, ad hoc | 02 |
| Forecast file, read side (Python and JS), website blob | none | 03 |
| "Your program" picker, verdicts on course and courses pages | redesign has a year-only picker, no forecast | 04 |
| Bot profile, verdict lines, Mini App profile API | bot has no profile (`subscriptions/models.py:7-24`) | 05 |
| Mini App profile picker and verdicts | redesign ticket 10 builds the Mini App watches | 06 |
| Final forecast on the VM, bot table, deploy | — | 07 |
| Score the frozen forecasts on real Spring 2027 results | — | 08 |

## 2. Rules (agents run in parallel with the redesign)

- **The redesign's rules apply** (its §2): its hot files, Modern Web Guidance for every
  ticket that writes HTML, CSS or client JS (04, 06), pure logic in
  `frontend/src/model/*.mjs`, DOM in `.ts`, no edits to `instructor_normalization.py`.
- **Hot files shared with the redesign**: `static_manifest.py`, `website_service.py`,
  `manifestData.mjs`, `Makefile`, `pyproject.toml` with `uv.lock`. Merge one ticket at a
  time, after any redesign ticket touching the same file.
- **Reserved version**: `MANIFEST_VERSION = 3` is ticket 03's (the redesign's ticket 04
  takes 2). Both validators change in the same ticket; no reader accepts 2.
- **The VM never trains.** scikit-learn, pandas and pdfplumber go in a uv dependency
  group `forecast`, never in `[project].dependencies`. Only `seatwatch forecast build`,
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
| Priority PDFs, one per term | `priorities/<semester-slug>.pdf` | copy `output/estimator/prio/{sp25,fa25,sp26,fa26,sp27}.pdf` |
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

Parse each PDF's table (`pdfplumber`, as `output/estimator/bt/prio.py` does) into, per
course code (cross-listed codes split on `/`, each code its own entry):

- `prereq`, `n_prereq`, `max_prereq_level`, `coreq`, `antireq` (as today);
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
  - `"Undeclared <SCHOOL>"` → `{school, undeclared: true}`;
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
course is the first tier with a matching rule, else 3. **Your slot** is
`P{round} Y{year}` with year written `Y1`, `Y2`, `Y3` or `Y4+` (5 and 6 → `Y4+`), and `P3`
for round 3. A course with `permission` and no matching rule gives `permission`. A course
missing from the PDF gives round 1 (as `personal.py` does).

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
calibration on out-of-fold predictions, monotone smoothing across slots. **Drop** grade
features and handbooks (Decision 7). Commands:

- `seatwatch forecast backtest`: tests on each of Spring 2026 and Fall 2026, training on
  the other plus Fall 2025 (Decision 14), and prints the AUC and Brier table per slot (copy-history baseline and the
  model).
- `seatwatch forecast build --semester "Spring 2027"`: trains on the training terms of
  Decision 14 and writes `data/forecasts/<semester-slug>.json`
  (section 3.3). It refuses to overwrite an existing file unless given `--replace`.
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
  "model": "v5",
  "slots": ["P1 Y3", "P1 Y2", "P1 Y1", "P2 Y4+", "P2 Y3", "P2 Y2", "P2 Y1", "P3"],
  "programs": {"SCAI": ["Computer Science", "..."], "SSH": ["..."]},
  "courses": {
    "CSCI 390": {
      "permission": false,
      "tiers": [[{"school": "SCAI", "major": null, "year": null, "undeclared": false}], [], []],
      "p1": [80, 70, 84, 186], "p2": [0, 0, 0, 186], "changed": false,
      "sections": {"1L": {"p": [0.01, 0.05, 0.20, 0.55, 0.60, 0.66, 0.70, 0.74],
                          "reasons": [{"code": "history", "term": "Spring 2026", "match": "instructor",
                                       "prof": "...", "fullBy": "P1 Y2"},
                                      {"code": "seats", "cap": 40, "prevCap": 50}]}}
    }
  }
}
```

`sections` maps a section code to `p` (`p_full` for each entry of `slots`, rounded to
2 dp) and `reasons` (§3.5). `p1` and `p2` are per-year eligible counts, Y1 to Y4+.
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
| your slot is `P1 Y4+` | `likely open` |
| `p < 0.25` | `likely open` |
| `0.25 ≤ p < 0.6` | `risky` |
| `p ≥ 0.6` | `likely full` |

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
(ticket 04).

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
| `history` | `term`, `match` (`instructor`/`course`), `prof`, `fullBy` (slot or null) | `Last Spring with Rybakova: full by P1 Y2` / `Last Spring (other professor): seats left through P3` | a same-season previous term exists |
| `new` | `level`, `dept` | `New course: estimated from similar CSCI 300-level courses, so less certain` | no history at all |
| `seats` | `cap`, `prevCap` | `40 seats, down from 50 last Spring` | the change is at least 10% |
| `demand` | `p1`, `p2` (per-year counts, as §3.1's `p1_y*`/`p2_y*`) | `About 420 students with earlier priority register before your slot, for 40 seats` | profile has a slot, the sum ahead of it is > 0 |
| `priority` | `changed` | `Priority list changed since last Spring` | `list_changed` |
| `popular` | `prof`, `share` | `Rybakova's sections usually fill in round 1` | the instructor's prior sections were full by `P2 Y4+` in at least half of cases |

Show `history` or `new` first, then the rest in table order, three at most (two in the
bot). `demand` depends on the reader's slot, so it is computed at read time from the
course's counts. The others are per section and profile-free. Course-level fields
(`p1`, `p2`, `changed`) sit on the course entry, section-level ones on the section.
Wording lives only in `read.py` and `forecast.mjs`.

## 4. Website (tickets 03, 04)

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
  professor; the priority lists; class sizes. It is more reliable for round 1 than for
  rounds 2 and 3, and it is a guide, not a promise. It doesn't know about seats added or
  sections opened after the build date.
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
| E1 | 01 → 02 | Wed 9 Dec | `seatwatch forecast backtest` and `build` work locally; the owner can build forecasts |
| E2 | (02, redesign 04) → 03 → 05 | Mon 14 Dec | Forecast blob in the local site build; `seatwatch forecast show`; bot `/profile` and verdict lines, tested locally |
| E3 | (03, redesign 06, 07, 08, 14) → 04; (04, 05, redesign 10) → 06 | Wed 16 Dec, with redesign C | Verdicts on course and courses pages and in the Mini App; `make check` and `make test-browser` green |
| Cutover | 07, inside redesign 13 | Thu 17 Dec | Live |
| Score | 08 | from Fri 25 Dec | `evidence/scoring.md` |

E1 runs side by side with redesign milestone A: it touches only `src/seatwatch/forecast/`,
`main.py`, `pyproject.toml`, `uv.lock`, `Makefile` (bootstrap), `.github/workflows/ci.yml`
and tests. E3 order on Wed 16 Dec: redesign 10 → 04 → 06 → redesign 12. 04 and 06 edit
pages and smoke tests that redesign 10 and 12 also edit, so they never run beside them.
Redesign 12 must keep the forecast reference in `static_manifest.py` and the forecast
glossary in `docs/architecture.md`. E3 is the tightest point of both specs. If redesign
10 slips, drop 06 first, then 04. 05 can start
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
| 6 | Priority tiers = rounds | *Assumed*, not confirmed with the registrar: 1st/2nd/3rd priority lists register in P1/P2/P3. Courses not in the PDF count as round 1. If the owner learns otherwise, only `read.py`/`forecast.mjs` and their shared vectors change. |
| 7 | Features to port | *Assumed*. v4 without grade and handbook features: neither added signal (`evidence/research.md`). The grade features are exactly `g_rel`, `g_n`, `g_course_gpa`, `g_course_fw`. `g_pool1`, `g_pool12` and `g_cap` share the prefix but are pool features and stay. Ticket 02 must show the backtest stays within 0.01 AUC of v5 in every slot; if not, it ports the grade features back and says so. |
| 8 | Verdict thresholds | *Assumed*. `p_full` < 0.25 likely open, < 0.6 risky, else likely full; `usually fills by` at 0.5. Picked from the calibration table (`estimator4.log`): below 0.3 about 1 in 5 fill, above 0.7 about 3 in 4 or more. |
| 9 | Live state vs forecast | *Assumed*. Live wins once your slot opened or the section is full now. A forecast is only about the future. |
| 10 | Final forecast date | *Assumed*. Built Wed 16 Dec evening from the latest registrar data (sections added since 6 Dec included), shipped at cutover on 17 Dec, then frozen with the hash in `evidence/`. No rebuilds during the freeze. Sections added after the build show no verdict. |
| 11 | Live re-forecast during registration | *Assumed*: out of scope for Spring 2027. It needs the model on the VM or a laptop loop during the freeze. Listed in section 10. |
| 12 | Redesign's "Your slots" | *Assumed*. The header strip stays year-based as the redesign specifies; only the per-course slot uses the priority rules. This spec doesn't change the redesign's tickets. |
| 13 | Past terms not in settings | *Assumed*. Spring 2025's slots live in `forecast/past_slots.py`, used only by the forecast. Adding Spring 2025 to `settings.toml` would make the scheduler and site treat it as a configured semester. |
| 14 | Training rows | **Owner, 2026-12-06** (v5). Train on the labels of every complete regular term that has an earlier regular term to draw history from: Fall 2025, Spring 2026 and Fall 2026 for Spring 2027. Spring 2025 is history only (nothing before it; the 2024 DBs are fixtures). Adding Fall 2025 lifted mean AUC .851 -> .860 (Fall 2026 test) and .852 -> .866 (Spring 2026 test), Brier lower in both (`evidence/research.md`, "More training terms"). The backtest tests on each of Spring 2026 and Fall 2026 with the other plus Fall 2025 as training. |
| 15 | Profile without a program | *Assumed*. No per-course slot or verdict, only `usually fills by` and a prompt. Most rules name a school, so a year alone would put almost every course in P3, which is wrong. |
| 16 | Reasons | *Assumed*. Facts from the model's inputs (history, seats, demand ahead, priority change, professor), not SHAP-style attributions. Attributions over a seed-averaged, calibrated, monotone-smoothed ensemble are noisy and hard to word. Facts are true whatever the model weighs, and the reader can check them. The order is fixed (§3.5). |

## 8. Out of scope

- Live re-forecasting at each slot opening (Decision 11).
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

1. `uv run --group forecast seatwatch forecast backtest` prints, for test terms Fall
   2026 and Spring 2026, calibrated AUC per slot within 0.01 of the v5 row in
   `evidence/research.md` (or higher), and beats copy-history in every slot.
2. `seatwatch forecast build --semester "Spring 2027"` writes a JSON that passes its
   schema test. Its `p_full` agrees with `output/estimator/bt/forecast_spring_2027_v5.csv`
   on matching sections with Spearman ≥ 0.9 in every slot (test in ticket 02, skipped
   when `data/` is absent).
3. A fresh `uv sync --locked --group dev` (no `forecast` group) installs no sklearn,
   pandas or pdfplumber. `seatwatch --help`, `seatwatch forecast --help` and the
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
   whose fixture `p_full` at the reader's slot is 0.7 shows `likely full` and `usually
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
12. `evidence/scoring.md` (ticket 08) reports AUC, Brier and the verdict confusion table
    of every frozen Spring 2027 forecast (v1–v5 and the shipped one) against real
    labels, with each file's hash checked first.
13. For a fixture section with instructor history, a 20% seat cut and a profile with a
    slot, the site's Why list and the bot line show `history`, `seats` and `demand`
    reasons in §3.5's order and wording (shared vectors, browser test, bot test).

## 10. Later: suggestions not in this spec

Worth doing after Spring 2027, in rough order of value:

1. **Poll fast through the registrar hang.** The first snapshot after a slot opens comes
   80–300 s late in every term, and Fall 2026 polled every 5 minutes. Polling every
   ~15 s for the first 10 minutes after each slot would give fill-speed labels in
   minutes ("gone in 1 vs 3 vs 5 minutes"). There is already an open task card for this.
2. **Live re-forecast at each slot opening.** The round-2 live update already lifts
   round-2 AUC to 0.95–0.98. Doing it at every slot needs a small sklearn-free model (export
   the trees, or a logistic model on live features) that can run in the VM's memory.
3. **Old end-of-term history for Fall terms.** The Fall 2023 and Fall 2024 XLS files
   lifted the Fall 2026 backtest (+.001 to +.012 AUC) but not Spring
   (`evidence/research.md`, "Five more signals"). Retest for Fall 2027.
4. **Retrain each term.** After Spring 2027 there are four training terms instead of three, so the backtest gets less noisy and new features can be tested more fairly.
5. **Watch counts as demand.** How many bot users watch a section before registration
   is a direct demand signal. It needs the owner's approval to read the production bot
   DB, and enough users.
6. **Confirm tiers = rounds** with the registrar (Decision 6).
7. **Planned-course data from nuspace**, if they collect it (students' planned
   courses would be the best demand signal available).
8. **Stop smoke seeding from writing into real `data/`** (`scripts/seed_smoke_data.py`
   defaults to the real data dir; it planted a fake 2026-07-29 snapshot). There is an
   open task card.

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
