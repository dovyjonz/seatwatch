# 02: Model, backtest and forecast build

Status: ready-for-agent
Blocked by: 01
Size: subtle
Touches: `src/seatwatch/forecast/` (new: `timeline.py`, `labels.py`, `features.py`, `model.py`, `build.py`, `equivalents.py`), `src/seatwatch/main.py` (the `forecast` subcommands), `docs/operations.md` (inputs and commands), `tests/forecast/`
Milestone: E1

## Work

Spec §3, §3.2 (with §3.2.1, §3.2.2), §3.3, Decisions 4, 7, 10, 17, 18. Port `output/estimator/bt/estimator2.py` (v4)
with `timeline.py` and the Spring 2025 XLS merge (`xls_frames`). v5 is v4 trained on
one more term; `bt/freeze_v5.py` shows how Fall 2025's rows are built and pooled. Read
`evidence/research.md` first for what each part is for and what was dropped.

- Slots and their times come from `settings.toml` through `registration.py`, plus
  `past_slots.py` for Spring 2025 (Decision 13).
- Training rows: Decision 14 (Fall 2025, Spring 2026, Fall 2026 for Spring 2027). Fall's Y1 slot a week later, and Fall 2026's P1 Y2 at 14:00, are already in
  settings.
- Labels: `full_<slot>` = no free seat when the slot opens, from the timeline. Keep the
  research's exact definition (read `term_sections`).
- Features as v4, minus grades and handbooks (Decision 7). Section matching by
  instructor identity uses `seatwatch.data.instructor_normalization.instructor_identity`
  (public function; don't edit the module).
- Model: the v4 HGB settings, seeds, out-of-fold isotonic calibration and monotone
  smoothing. Drop columns that are all-NaN in training (the research hit a crash there).
- **Two steps** (spec §3.2). First reproduce v5 exactly and paste its backtest. Then
  build v6 on top, in the same code (no v5 switch is kept):
  - calibration: out-of-fold predictions from the same 3-seed ensemble as the final
    model, course-grouped 5-fold over all training rows; isotonic vs per-slot logistic
    recalibration by out-of-fold Brier; Decision 17's keep rule;
  - `equivalents.py` with the §3.2.1 table, applied to every history lookup listed
    there (same-season, second same-season, other-season, `p_new_course`, department ×
    level prior, `cap_ratio`, `list_changed`, the `history` reason's `as`);
  - section types compared case-insensitively, with `PLB`, `CHLB` and `CLB` matched as
    `B` (§3.2.1);
  - the review list of §3.2.1 ("Finding candidates"), printed by `build` and
    `backtest`;
  - the requisite-count test of §3.2 (Decision 20): backtest without `n_prereq` and
    `max_prereq_level`, apply the keep rule, and paste both tables in Comments.
- `backtest` also prints the chronological Fall 2025 → Spring 2026 row, per-slot
  reliability bins with counts (0–0.1, 0.1–0.25, 0.25–0.4, 0.4–0.5, 0.5–0.6, 0.6–0.75,
  0.75–0.9, 0.9–1), and, per slot, the count, mean prediction and full rate of sections
  with no eligible demand ahead.
- `seatwatch forecast backtest` and `seatwatch forecast build --semester … [--replace]`
  (§3.2), both importing sklearn and pandas lazily. `build` writes §3.3's JSON
  (`schemaVersion` 1, `model` "v6", slots in the redesign's names) and the diagnostics
  CSV (§3.2.2: raw, calibrated and final `p_full`, `history`, `cap_change`,
  `list_changed`), and prints both sha256.
  Writing JSON from a DataFrame: round to 2 dp, sort keys, no NaN (omit sections with
  no prediction). Also write §3.5's facts: `reasons` per section (`history` or `new`,
  `seats`, `popular`) and `p1`, `p2`, `changed` per course, from the same feature
  frame the model used.
- `docs/operations.md`: a short "Registration forecast" section: inputs under
  `data/estimator/`, the build command, that it runs on the laptop, and how the file
  reaches the VM (ticket 07).
- Tests with a temporary SQLite fixture of two small terms (a dozen sections each):
  labels at each slot, monotone output, JSON schema, refusal to overwrite without
  `--replace`, an equivalence row redirecting a renamed course's history (and a `None`
  row making it new, and a target-term limit), a `PLB` section finding its `B`
  history, and the candidate list flagging a course whose 1st-tier years changed. The full-data checks (criteria 1 and 2) are tests marked to skip when
  `data/` lacks the DBs.

## Done when

- Spec acceptance criteria 1, 2 and 3 hold on the owner's laptop. Comments hold the
  backtest tables of the v5 step and of v6 (with the calibrator chosen, Decision 17's
  outcome, the chronological row and the reliability bins), the no-demand-ahead check,
  the candidate list for Spring 2027 (with any rows the owner added from it), the
  P1 Y1 `p_full` of the `WCS 210/ASC 200` sections before and after, and the number of
  Spring 2027 sections without history before and after the type aliases.
- If any slot misses v5 by more than 0.01 AUC, the grade features are ported back
  (`g_rel`, `g_n`, `g_course_gpa`, `g_course_fw` with publication lags from
  `evidence/research.md`) and the result is recorded. Don't tune further.
- `make check-fast` green; `uv run --group forecast pytest tests/forecast` green.

## Comments
