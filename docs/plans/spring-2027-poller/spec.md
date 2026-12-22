---
status: built (4 of 4 slices), live since 2026-12-15
updated: 2026-12-15
scope: pre-Spring 2027 capture hardening, filtered UG polling, raw metadata/requirements capture, offline DuckDB analytics
---

# SeatWatch Immediate Improvements (Pre-Spring 2027): Spec

Source: Prospective brainstorming, live registrar endpoint verification (2026-12-10), and cross-family review by Claude Opus 5.5 (`agy-claude`).
Target registration window: **Spring 2027 opens 2026-12-22 09:00 Asia/Almaty** (12 days out).
Code freeze for VM changes: **2026-12-18** (4 days ahead of P1, leaving time for the pending runtime rollout in [Restructure](../repository-restructure/spec.md) and well outside the milestone window per [docs/operations.md](../../operations.md)).

---

## 1. Goal & Current State

Close the highest-leverage data-capture gaps before Spring 2027 opens, without touching the v2 SQLite schema (`PRAGMA user_version = 2`), Litestream layout, or the ~$10/year static architecture:

| Area | Current State | Verified Gap / Risk |
|---|---|---|
| **Scheduler `T=0` capture** | Two compounding issues in [scheduler.py](../../../src/seatwatch/automation/scheduler.py): (1) the loop spawns `downloader.download()` non-blockingly and immediately sleeps `HOT_CAP_SECONDS = 300` using the *previous* poll's score ([scheduler.py:695-704](../../../src/seatwatch/automation/scheduler.py)); (2) `Cadence.step` sets `reset = True` on any mode change (`quiet → burst`), forcing **another** `RESET_INTERVAL_SECONDS = 300` ([scheduler.py:207-213](../../../src/seatwatch/automation/scheduler.py), locked in by [test_scheduler_cadence.py:23-24](../../../tests/automation/test_scheduler_cadence.py)). Timeouts also zero the score, and `httpx`'s `timeout=30.0` is per-phase rather than a total deadline ([downloader.py:106](../../../src/seatwatch/automation/downloader.py)). | Burst 10s polling doesn't actually begin until **~`T+10m`** (even longer if `T=0` times out)—missing the fastest sell-out window of every priority gate. |
| **Download telemetry** | [commands.py:106-111](../../../src/seatwatch/cli/commands.py) logs `Poll <status> duration=...` for parse + store only; download latency, bytes, and failed-attempt status/errors are not logged. | Cannot evaluate Slice 1 retry behavior or measure registrar hang durations around `T=0`. |
| **XLS payload overhead** | `settings.toml` polls `xls_school_schedule_by_term&termid=826` (all levels: 730 KB, 2,831 rows, 6.32s off-peak); [snapshot_processor.py:44-46](../../../src/seatwatch/data/snapshot_processor.py) discards 43% of rows (`GrM`, `PhD`, `CPS NUFYP`). Non-UG edits also mutate `rows_digest`, triggering no-op SQLite `last_seen_at` writes and extra Litestream WAL replication (R2 egress). | Unnecessary download latency, parse CPU/RAM, and Litestream WAL churn during bursts. |
| **Unarchived term metadata & requirements** | Raw XLS downloads are pruned to `KEEP_DOWNLOADS = 5` ([downloader.py:17](../../../src/seatwatch/automation/downloader.py)), discarding `School`, `Cr(US/ECTS)`, `Start/End date`, `Days`, `Time`, and `Room` (`cap:N`). Historical `course_requirements` PDFs are not archived locally. | Once Spring 2027 passes, schedule/room edits and term-specific prerequisite/priority PDFs cannot be reconstructed. |
| **Offline holistic analytics** | Only 4 saved DuckDB queries exist in `analysis/`; `snapshots` drops `last_seen_at` ([_base.sql:9-15](../../../analysis/_base.sql)) and [analysis.py:92-99](../../../src/seatwatch/analysis.py) exposes only `Close` (not `Drop`). | Existing 5-semester history (`Summer 2025`–`Fall 2026`) lacks queries for gate-of-death, cohort starvation, department responsiveness, Add/Drop liquidity, and professor demand. |

---

## 2. Verified Live Registrar Endpoint Summary (2026-12-10)

Probed with verified TLS (`scripts/fetch_registrar_ca.sh`, 3-cert chain OK):

- **UG-filtered XLS (`name=xls_school_schedule_by_term&termid=826&academiclevel=1`):** `200 OK`, `420,864 B` (-42.4% vs. `730,112 B` unfiltered), `2.663 s` (~2.4× faster vs. `6.322 s` off-peak). Contains all `1,605` UG rows (`421` UG courses with `Cap > 0`; `49` UG rows with `Cap == 0`). `SnapshotComparator` confirms **0 course/section/enrollment/capacity/instructor diffs** vs. unfiltered XLS.
  - **Critical gotcha:** Cell `(0, 0)` changes from `"Spring 2027"` to `"Undergraduate, Spring 2027"`. Both `ExcelReader.read_semester()` and `ExcelReader.read_excel_data()` read cell `(0, 0)` independently—if either misses normalization, `PollCommand` with `semester=None` falls back to the wrong DB and `MonitoringService` rejects every poll.
  - **Columns (15):** `School`, `Level`, `Course Abbr`, `S/T`, `Course Title`, `Cr(US)`, `Cr(ECTS)`, `Start date`, `End date`, `Days`, `Time`, `Enr`, `Cap`, `Faculty`, `Room` (e.g., `"Green Hall - cap:231"`). Across all levels in the unfiltered sheet (`2,831` data rows, `1,435` unique sections), `815` sections emit multiple rows (one per meeting day).
- **Course Requirements & Registration Priorities (`name=course_requirements&termid=<id>&academiclevel=1`):** `200 OK` (`application/pdf` only; `xls_course_requirements` returns `errorCode: "unknown"`) for **all 6 configured semesters** (`805, 822, 823, 824, 825, 826`). Vector-text 12-column table (`#`, `Abbr`, `Title`, `Cr(US)`, `Cr(ECTS)`, `PreRequisite`, `CoRequisite`, `AntiRequisite`, `1st–4th priority registration`). Wrapped `Abbr` cells (`ACCT\n201`) require table-geometry extraction (done offline, not on the VM).
- **Public Course Catalog JSON (`my-registrar/public-course-catalog/json`):** Unauthenticated (~100–280 ms), but **unusable for live polling or primary requirements**: `getSemesters` omits Spring 2027 (`826`) and `getSearchData` silently dumps all 5,472 historical rows when passed `826`; `getSchedule` is per-`courseId` only with **no waitlist field**; scalar `searchParams[levels]=1` throws raw Oracle SQL `ORA-00936` (`source.php:178`); `getCourseDescription` returned empty prereqs where `getSearchData` had them.

---

## 3. Scope & Slices

### Slice 1 — Harden Scheduler `T=0` Burst Entry, Retry Cap & Download Telemetry *(Pre-Freeze)*
- **Touches:** `src/seatwatch/automation/scheduler.py`, `src/seatwatch/automation/downloader.py`, `tests/test_scheduler_cadence.py`, `tests/test_scheduler_loop.py`, `tests/test_event_driven_scheduler.py`, `tests/test_scheduler_coverage.py`, `tests/test_downloader.py`.
- **Outcome:**
  1. **Skip reset when entering burst:** In `Cadence.step()`, transition `quiet → burst` immediately uses `BURST_INTERVALS` (`60s` at `12+`, `10s` at `25+`) instead of triggering `reset = True` → `RESET_INTERVAL_SECONDS = 300`. Keep the 300s reset for `burst → quiet`, waking from quiet silence, and day/night transitions. Update `test_scheduler_cadence.py:23-24`.
  2. **Wakeable wait anchored to `last_poll_start`:** Replace bare `await asyncio.sleep(wait)` in `TwoPhaseScheduler.start()` with a wakeable wait (`asyncio.Event` set when `_process_pending_polls_loop` finishes a poll). Compute next poll deadline as `last_poll_start + interval` (fire immediately if already elapsed) so waking mid-sleep never drifts or double-fires.
  3. **Unified hot-zone failure retry & total download deadline:**
     - Wrap `DataDownloader.download()` in `asyncio.timeout(35.0)` (total wall-clock deadline, closing `httpx`'s per-phase trickle loophole).
     - Track `poll_failed: bool` for **both** download exceptions *and* `PollResult(success=False)` (parse/semester errors).
     - Inside the existing `HOT_WINDOW = (-5m, +30m)` ([scheduler.py:53](../../../src/seatwatch/automation/scheduler.py)), a failed poll backs off politely (`20s → 30s → 60s` cap) with **at most 1 download in flight** while failing, instead of zeroing the score and sleeping `HOT_CAP_SECONDS = 300`.
     - Outside `HOT_WINDOW`, preserve existing quiet backoff behavior.
  4. **Download telemetry logging:** Log `Download <ok|failed> semester=... status=... bytes=... duration_s=...` (with safe error type on failure, no URLs/secrets) on every attempt so `T=0` hang behavior is measurable.
- **Rollback:** Redeploy previous git/jj revision and restart `seatwatch.service`.

### Slice 2 — UG-Filtered XLS Support (`&academiclevel=1`) with Shared Semester Normalization *(Pre-Freeze)*
- **Touches:** `src/seatwatch/data/excel_reader.py`, `settings.toml`, `tests/test_excel_reader.py`, `tests/test_monitoring_service.py`, `tests/test_cli_commands.py`.
- **Outcome:**
  1. Add one shared `normalize_semester_label(raw: str) -> str` helper in `excel_reader.py` stripping known registrar level prefixes (`"Undergraduate, Spring 2027"` → `"Spring 2027"`; bare `"Spring 2027"` unchanged), called by **both** `ExcelReader.read_semester()` and `ExcelReader.read_excel_data()`.
  2. Update `Spring 2027`'s `registrar_url` in `settings.toml` to append `&academiclevel=1`. (Note: this URL is also surfaced as the source link on the public dashboard via [website/catalog.py:62](../../../src/seatwatch/website/catalog.py), giving undergraduate visitors a cleaner UG-only download.)
  3. Add unit tests using small synthetic workbooks covering `read_semester()`, `read_excel_data()`, and `PollCommand.run_with_result(file_path=..., semester=None)` with `"Undergraduate, Spring 2027"` so the `semester=None` first-poll path is explicitly verified.
  4. Perform a one-time manual parity re-check against live Spring 2027 full vs. UG-filtered XLS during a busy weekday before Dec 18 (not committed as a test fixture).
- **Rollback:** Remove `&academiclevel=1` from `settings.toml` and restart `seatwatch.service`.

### Slice 3 — One-Off Raw Requirements PDF Archive & Optional Out-of-Band Schedule Archive *(Pre-Dec 22, Zero VM Risk)*
- **Touches:** `scripts/archive_requirements.py` (or `seatwatch archive-requirements` CLI, stdlib/`httpx` only — **no `pdfplumber` on the VM**).
- **Outcome:**
  1. Download and archive the **6 raw `course_requirements&termid=<id>&academiclevel=1` PDFs** (`805, 822, 823, 824, 825, 826`) right now using the verified `ca_bundle`, keyed by `<semester_stem>_<sha256[:12]>.pdf` into a backed-up location (operator workstation + R2 bucket, since Litestream only replicates SQLite DBs in [scripts/litestream.yml](../../../scripts/litestream.yml)). Defer PDF table parsing (`pdfplumber` in an optional dev/analysis dependency group) to post-registration offline work.
  2. **Optional (only if operator wants Spring 2027 mid-reg room/time edit history without touching `_process_file` hot path):** Save a gzipped copy of the raw XLS into `data/schedule_archive/<semester_stem>/<utc_iso_safe>_<sha12>.xls.gz` only when a digest of the *non-enrollment* columns (`School, Level, Course Abbr, S/T, Course Title, Cr(US), Cr(ECTS), Start date, End date, Days, Time, Faculty, Room`, including `Cap == 0` UG rows) changes—computed **after** `rows_digest` early-return, reading the previous hash from disk on restart, using sanitized UTC timestamps (never raw registrar timestamp strings), and synced off the VM after registration. Any archive error logs a warning and never fails a poll.

### Slice 4 — Group 1 Offline DuckDB Holistic Analytics (`analysis/*.sql`) *(Post-Freeze / Offline — Zero Production Risk)*
- **Touches:** `src/seatwatch/analysis.py`, `analysis/_base.sql`, `analysis/gate_of_death.sql`, `analysis/cohort_starvation.sql`, `analysis/department_responsiveness.sql`, `analysis/add_drop_liquidity.sql`, `analysis/professor_demand.sql`, `analysis/course_cadence_and_anomalies.sql`, `tests/test_analysis.py`.
- **Outcome:**
  1. Expose `last_seen_at` in `snapshots` ([analysis/_base.sql:9-15](../../../analysis/_base.sql)) so queries can bound observation gaps (quiet mode polls up to 2h day / 4h night).
  2. Expose `registration_deadline (semester VARCHAR, label VARCHAR, deadline_at TIMESTAMP)` in [src/seatwatch/analysis.py](../../../src/seatwatch/analysis.py) from `settings.toml` `deadlines` (`Drop`, `Close`). Handle `NULL` deadlines gracefully because `Spring 2026`, `Fall 2025`, and `Summer 2025` currently have no configured `deadlines` in `settings.toml`.
  3. **Canonical metric definitions (never use `overall_fill`, which double-counts multi-day rows):**
     - `course_full`: matches `calculate_availability()` required-type-full semantics (all active sections of at least one `section_type` have `enrollment >= capacity`).
     - `first_full_at`: earliest `observed_at` inside `registration_window` where `section_full` / `course_full` holds.
     - `reopened`: transition from `enrollment >= capacity` at snapshot `k` to `enrollment < capacity` at snapshot `k+1` (section still active, `capacity > 0`).
  4. Add 6 saved queries with explicit output schemas:
     - `gate_of_death.sql`: `(semester, course_code, section_code, first_full_at, gate_label, minutes_after_gate, prev_gap_seconds, ever_reopened)`
     - `cohort_starvation.sql`: `(semester, priority, label, gate_at, department, total_courses, full_courses, pct_courses_full, total_seats, filled_seats, pct_seats_full)` *(note: denominator is all UG courses until priorities are joined in future work)*
     - `department_responsiveness.sql`: `(semester, department, courses_hitting_full, courses_with_cap_bump_or_add, median_hours_to_intervention, total_seats_added, max_overcap_seats, pre_gate_enrolled_seats)`
     - `add_drop_liquidity.sql`: `(semester, course_code, section_code, window_phase ['pre_drop' | 'drop_to_close' | 'no_deadline'], visible_reopen_count, median_open_minutes, median_poll_gap_minutes)`
     - `professor_demand.sql`: `(semester, course_code, instructor, sections_count, median_minutes_to_80pct, course_median_minutes_to_80pct, tba_to_named_count, swap_count, delta_enrolled_60m_after_change)` *(descriptive correlation; includes active gate label)*
     - `course_cadence_and_anomalies.sql`: `(course_code, semesters_offered, terms_list, cadence_class, ghost_section_count, pre_gate_edit_events, pre_drop_48h_net_delta)`
  5. Exercise all 6 queries against synthetic multi-semester fixtures (including a semester with `NULL` deadlines) in `tests/test_analysis.py`.

---

## 4. Build Order & Rollout Guardrails

| Milestone | Slices | Target Date | Leaves Working |
|---|---|---|---|
| **M0 — Pending Runtime Rollout** | Finish pending steps in [Restructure](../repository-restructure/spec.md) (sync and check the VM) | Before Dec 18 | Baseline production VM tuned and healthy. |
| **M1 — Pre-Freeze Poller Hardening** | Slice 1 (`T=0` burst fix + download telemetry) → Slice 2 (`&academiclevel=1` + shared normalizer) | Freeze **Dec 18** | Verified via fake-clock `T-5m..T+30m` simulation + `seatwatch rehearse`; ready for authorized VM deploy well before Dec 22. |
| **M2 — Raw Preservation** | Slice 3 (archive 6 raw requirements PDFs off-VM; optional raw XLS metadata archival) | Before Dec 22 | Spring 2027 & historical requirements preserved in backed-up storage. |
| **M3 — Offline Analytics** | Slice 4 (6 DuckDB queries + `registration_deadline` + `last_seen_at`) | Anytime (offline) | Full Group 1 retrospective analysis runnable on existing DBs + Spring 2027 once captured. |

---

## 5. Decisions

| # | Question | Choice | Status |
|---|---|---|---|
| 1 | Why did burst start late at `T=0`? | Both `asyncio.sleep(300)` without poll-completion wake **and** `Cadence.step`'s `reset = True` → `300s` on `quiet → burst`. Fix both; skip reset when entering burst. | **Verified 2026-12-10** |
| 2 | Switch Spring 2027 URL to `&academiclevel=1`? | Yes, with one shared `normalize_semester_label()` used by both `read_semester()` and `read_excel_data()`. Reduces download latency ~2.4× and stops non-UG edits from churning `rows_digest` / Litestream WALs. | **Owner, 2026-12-10** |
| 3 | Defer alert fast-path & personal instructor-reveal alerts? | **Yes — deferred out of pre-Dec 22.** Across ~1,400 sections a 30s floor risks constant channel spam (Telegram 20 msg/min cap) and delivery batch pileup; `ReportFormatter` is shared with channel reports. Measure real `add_drop_liquidity` on history first (Slice 4) before designing a scoped fast-path. | **Owner, 2026-12-10** |
| 4 | Defer `pdfplumber` parser off the VM? | **Yes.** Archive the 6 raw PDFs now (zero extra VM deps); parse offline later in an optional dependency group. | **Owner, 2026-12-10** |
| 5 | Use `public-course-catalog/json` in live polling? | **No.** Verified missing `826`, per-course only, no waitlist field, and `ORA-00936` / empty-prereq bugs. | **Verified 2026-12-10** |

---

## 6. Out of Scope (Deferred to [Roadmap ideas](../roadmap-ideas/spec.md))

- Urgent alert fast-path & watched-section instructor-reveal digests (revisit after measuring `add_drop_liquidity`).
- PDF requirements parser (`pdfplumber`), SQLite schema v3, and fixing `overall_fill` multi-day row weighting (changes `state_hash`).
- Public "State of NU Registration" site pages, Electives Eligibility Finder, Plan A/B/C Survival Simulator, grade distributions, Nuspace static JSON feed, and read-only `myRegistrar` extension.
- Production VM deploy, `poll`, `baseline`, and unit restarts (each requires separate explicit operator authorization per [docs/operations.md](../../operations.md)).

---

## 7. Acceptance Criteria

1. **Slice 1 (fake-clock `T-5m..T+30m` simulation):**
   - `T=0` poll completes at `T+15s` with `score = 30` → enters `burst` with `reset = False` and fires next poll at `T+15s` (or `last_poll_start + 10s`, immediately since elapsed), **not** `T+5m` or `T+10m`.
   - `T=0` poll times out (or slowly trickles past total 35s deadline) or returns `PollResult(success=False)` inside `HOT_WINDOW` → retries at bounded backoff (`20s → 30s → 60s`) with at most 1 in-flight download, and logs download duration/status/error.
2. **Slice 2:** Synthetic workbook with cell `(0, 0) = "Undergraduate, Spring 2027"` resolves cleanly through `ExcelReader.read_semester()`, `ExcelReader.read_excel_data()`, and `PollCommand.run_with_result(file_path=..., semester=None)` into semester `"Spring 2027"` with `canonical_state_hash` matching an identical bare `"Spring 2027"` sheet.
3. **Slice 3:** All 6 `course_requirements` PDFs (`805..826`) downloaded with verified `ca_bundle`, non-empty `%PDF-` magic verified, and stored off-VM. (If optional raw XLS archival is enabled: unchanged metadata writes 1 file across restarts; sanitized filename contains no `/`; failures never abort a poll.)
4. **Slice 4:** `seatwatch analyze` lists all 10 queries (4 existing + 6 new); `tests/test_analysis.py` verifies exact column names and expected rows for all 6 queries on multi-semester fixtures including a semester with `NULL` deadlines and multi-day/multi-type courses.

---

## 8. Verification

```bash
uv run pytest tests/test_scheduler_cadence.py tests/test_scheduler_loop.py \
  tests/test_event_driven_scheduler.py tests/test_scheduler_coverage.py \
  tests/test_downloader.py
uv run pytest tests/test_excel_reader.py tests/test_monitoring_service.py tests/test_cli_commands.py
uv run pytest tests/test_analysis.py
make check-fast

# Manual pre-freeze checks (network required, read-only on live DB)
uv run seatwatch rehearse --semester "Spring 2027"
```

## Comments

- 2026-12-10: Marked `ready-for-agent` after live registrar endpoint probes, cross-family review by `agy-claude`, and owner sign-off on all decisions.
- 2026-12-11: overlap with redesign ticket 28, which landed on `estimator-run` after this spec's
  base (`main`). It adds `priorities_url` (the same `course_requirements` PDF) for Spring 2027 and
  Fall 2026, an hourly `seatwatch priorities refresh` unit, and `pdfplumber` as a main dependency,
  so Decision 4 ("off the VM") no longer holds once that branch ships. `data/estimator/priorities/`
  on the owner's laptop already has PDFs for Spring 2025, Fall 2025, Spring 2026, Fall 2026 and
  Spring 2027. Before building Slice 3, reuse that downloader and fetch only what is missing.
  Slice 2 edits the line above `priorities_url` in `settings.toml`: expect a small merge there.
- 2026-12-11: all four slices built. Choices and findings:
  - **Slice 1.** The 20/30/60 s retry waits run from the failure, not from the poll start: after a
    35 s timeout a start-based 20 s would mean no pause at all. A retry is cut short so a poll
    still starts at the next gate.
  - **Found on the way:** since 5 Nov every poll that stored a change failed in
    `_check_and_trigger_updates` (unset `semester`), so only the :15/:45 reports worked and change-driven
    reports and site updates never ran. Fixed here; `ec40fee7` has the bug too.
  - **Slice 2.** Live re-check Fri 2026-12-11 16:16: undergraduate-only and full files gave the same
    state hash (419 courses); 421 KB in 3.0 s against 733 KB in 5.1 s.
  - **Slice 3.** No script: `download_pdf` from `seatwatch.priorities` already does this. PDFs for all
    six terms are in `data/registrar_archive/requirements/` on the owner's laptop. The optional XLS
    archive was not built.
  - **Slice 4.** `professor_demand` has a tenth column, `active_gate_label`, for the gate label its note
    asks for. `last_seen_at` is not written for unchanged files, so poll gaps are upper bounds.
- 2026-12-11: cross-family review (Gemini 4 Neon) found nine defects, all fixed: overlapping retries
  when the hot window ends mid-backoff, webhook request data in Sentry events, and window and seat
  errors in the new queries.
- 2026-12-11, left for the owner:
  - Copy `data/registrar_archive/requirements/` to R2.
  - Archive Spring 2027 requirements once more just before 22 Dec; the list grew from 430 to 435
    courses between 9 and 11 Dec. Run `scripts/fetch_registrar_ca.sh` once, then
    `seatwatch priorities refresh --semester "Spring 2027"`: it keeps the PDF whenever the content
    changed. The scheduler does the same hourly once
    [staggering](../stagger-runtime-work/spec.md) slice 2 is deployed.
  - `seatwatch rehearse --semester "Spring 2027"` on the polling host, then the authorized deploy.
