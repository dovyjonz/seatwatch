# 02: Model, backtest and forecast build

Status: ready-for-agent
Blocked by: 01
Size: subtle
Touches: `src/seatwatch/forecast/` (new: `timeline.py`, `labels.py`, `features.py`, `model.py`, `build.py`), `src/seatwatch/main.py` (the `forecast` subcommands), `docs/operations.md` (inputs and commands), `tests/forecast/`
Milestone: E1

## Work

Spec §3, §3.2, §3.3, Decisions 4, 7, 10. Port `output/estimator/bt/estimator2.py` (v4)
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
- `seatwatch forecast backtest` and `seatwatch forecast build --semester … [--replace]`
  (§3.2), both importing sklearn and pandas lazily. `build` writes §3.3's JSON
  (`schemaVersion` 1, `model` "v5", slots in the redesign's names) and prints its sha256.
  Writing JSON from a DataFrame: round to 2 dp, sort keys, no NaN (omit sections with
  no prediction). Also write §3.5's facts: `reasons` per section (`history` or `new`,
  `seats`, `popular`) and `p1`, `p2`, `changed` per course, from the same feature
  frame the model used.
- `docs/operations.md`: a short "Registration forecast" section: inputs under
  `data/estimator/`, the build command, that it runs on the laptop, and how the file
  reaches the VM (ticket 07).
- Tests with a temporary SQLite fixture of two small terms (a dozen sections each):
  labels at each slot, monotone output, JSON schema, refusal to overwrite without
  `--replace`. The full-data checks (criteria 1 and 2) are tests marked to skip when
  `data/` lacks the DBs.

## Done when

- Spec acceptance criteria 1, 2 and 3 hold on the owner's laptop, and the backtest table
  is pasted in Comments next to v5's.
- If any slot misses v5 by more than 0.01 AUC, the grade features are ported back
  (`g_rel`, `g_n`, `g_course_gpa`, `g_course_fw` with publication lags from
  `evidence/research.md`) and the result is recorded. Don't tune further.
- `make check-fast` green; `uv run --group forecast pytest tests/forecast` green.

## Comments
