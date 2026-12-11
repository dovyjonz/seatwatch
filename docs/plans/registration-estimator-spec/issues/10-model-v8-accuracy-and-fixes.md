# 10: Model v8 (lean) — leakage fixes, core signals, priority damping and locked thresholds

Status: ready-for-agent
Blocked by: 02 (resolved)
Size: subtle
Touches: `src/seatwatch/forecast/` (`labels.py`, `features.py`, `model.py`, `build.py`, `verdicts.py`, `pools.py`), `src/seatwatch/priorities/rules.py`, `tests/forecast/`, `tests/priorities/`, `tests/fixtures/priorities/round_cases.json`, `docs/plans/website-redesign-spec/issues/28-priorities-pipeline.md` (note Undeclared rule update), `docs/operations.md`
Milestone: E1b

## Work

Spec §3.2.3, Decision 8, Decision 23, Decision 24, and `evidence/v7-audit-and-v8-benchmarks.md`.
Upgrade the forecast pipeline from v7 (`c05ff204`) to **Lean v8**: bug/leakage fixes, `FEATS_CORE`,
10-seed `max_features=0.4` HGB, and priority-aware empty-step damping. **No** handbook features
(`D`) and **no** RandomForest blend in v8 (Decision 23: `D` failed Decision 21's both-directions
keep rule, RF added only `0.0001–0.0004`, and `5b` + damping already hits `0.1295 / 0.1349 /
0.1549` with zero dependency on redesign 31/33). Both the v8 model and `VERDICT_THRESHOLDS` lock
in this ticket (Decision 24).

### 1. Leakage and correctness fixes (always ship)

1. **Pre-registration evaluation, target frames, and `typ` lookahead** (`labels.py`, `features.py`, `build.py`):
   - Exclude post-open sections (`first_seen >= opening - 1 min`, matching `labels.py:81`) from
     target-term `t_cap`/`t_n`, backtest evaluation, and built forecasts.
   - Fix `labels.py:86` so `typ` uses the section's pre-opening type rather than its end-of-term
     last value.
   - **Keep** all past-term sections in historical lookup tables (removing them hurts instructor
     match coverage).
   - **Training-row ablation:** on the final v8 stack (without `days_listed`/`late_added`), test
     keeping historically late-added rows in *training* vs excluding them from training; keep
     whichever yields lower mean Brier on Fall 2026 and Spring 2026 (masked), and record both in
     Comments.
2. **Drop artifact & duplicate model columns** (`features.py`):
   - Remove `days_listed`, `late_added`, `p1_pool`, and `p1_pool_per_seat` from `model_columns`
     (keep `n_prereq`/`max_prereq_level` dropped as in v7).
3. **Fix grade leakage & publication-date generalization** (`features.py:358-387`):
   - Pass `exclude_history` (or masked target term) into `with_grades` so the masked Spring 2026
     backtest never gives Fall 2026 training rows `SP2026` grades.
   - Replace the hardcoded `GRADE_PUBLICATION` dict ending at `SP2026` with a deterministic rule
     (`FA<YYYY>` -> `YYYY+1-02-10`, `SP<YYYY>` -> `YYYY-07-30`, matching `evidence/research.md`),
     keeping existing dates identical.
4. **Fix `SEEDS` no-op determinism bug** (`model.py:19-57`):
   - Set `max_features=0.4` on `HistGradientBoostingClassifier` and `SEEDS = tuple(range(10))` so
     multi-seed averaging is genuinely stochastic (inside course-grouped 5-fold OOF calibration and
     final fitting). Keep v7's smoothing -> per-slot logistic calibration -> variance-weighted
     monotone smoothing chain.
5. **Fix the four parser/lookup/reason bugs:**
   - **Undeclared year (`src/seatwatch/priorities/rules.py:121-124`):** keep `year` on
     `"<n> year UG <SCHOOL> Undeclared"` rules instead of clearing `year = None` (fixes **17 rules
     in 17 Spring 2027 courses**, all `1 year UG SSH Undeclared`). This updates redesign ticket
     28's original choice (`28-priorities-pipeline.md:38`): update `tests/fixtures/priorities/round_cases.json:42-43`
     and `tests/priorities/`, add a dated note in `28`'s Comments, and regenerate
     `data/priorities/spring-2027/latest.json` locally (VM refresh happens at cutover).
   - **Cross-list aliases & missing pools (`features.py:170-174`, `pools.py:106-111`, `features.py:318-320`, `build.py:411`):**
     resolve cross-listed course aliases **once** across `rules_by_key`, `pools`, and
     `write_forecast` (preserving full-code priority, then `/`-split codes) so order-flipped
     courses (`SMG 200/ECON 220`, `ASC 100`) never get `in_prio = 1` with missing pools. Fix
     `features.py:318-320` so missing pool columns stay **`NaN`** in `pool_ahead_*` rather than
     summing to `0` (eliminating false zero-ahead rows on all 63 unlisted sections).
   - **`o_only` reasons (`build.py:305-306`):** when a section has only other-season history
     (`o_tier > 0`, no `s_`/`s2_`), emit either an other-season `history` reason or a `new` reason
     (fixes the 21 `o_only` Spring 2027 sections currently emitting neither).
   - **`popular` threshold (`build.py:349`):** require `row.p_n >= 2` (in addition to `row.p_R2 >= 0.5`)
     before emitting the `popular` reason.

### 2. Validated Lean v8 features, priority-aware damping & locked thresholds

6. **`FEATS_CORE`** (`features.py`, `labels.py`):
   - Per-slot `pool_step_<slot>` (newly eligible students entering right before each slot, matching
     `AHEAD_COLUMNS`; preserve `NaN` when pools are missing).
   - Capacity structure: `cap_share` (`cap0 / t_cap`), `is_tiny_cap` (`cap0 <= 5`),
     `course_min_type_cap`, `cap_vs_limiting`, `course_n_types`.
   - Empirical-Bayes smoothed instructor popularity with prior strength **`k = 5`**
     (`(sum_full + 5 * prior) / (n + 5)` over prior terms only: `eb_p_R1Y3`, `eb_p_R1Y2`,
     `eb_p_R1Y1`, `eb_p_R2Y4`, `eb_p_ALL`) and within-course relative instructor popularity
     (`rel_cur_eb_p_R1Y1`, `rel_cur_eb_p_R2Y4`, `rel_cur_eb_p_ALL`).
   - **Slot-specific** continuous fill history (exactly 4 columns per slot model:
     `s_h_fill_<s>`, `s_c_fill_<s>`, `o_h_fill_<s>`, `s_proj_crs_<s>`; do **not** pass all 8 slots'
     fill columns to every slot model).
7. **Priority-aware empty-step damping (`model.py`, `build.py`)**:
   - Applied after monotone smoothing, for non-permission courses present in the priority PDF
     (`in_prio == 1`, `permission == 0`, and non-NaN pools):
     - When `pool_step_j == 0` (`AHEAD_COLUMNS[j] == 0`) and the elapsed window before slot `j` is
       `<= 24h` (excluding Fall's 7-day `P1 Y2 -> P1 Y1` gap), damp the jump `p_j - p_{j-1}`.
     - Ablate **guarded** (`pool1 > 0` for `zero_ahead_cap = 0.05`) **flat `{0.05, 0.06}`** and
       **proportional `{0.05, 0.06}`** (`p_j <= p_{j-1} + alpha * (1 - p_{j-1})`) on the clean
       backtest (drop `0.04` which already regressed Spring). Also check whether exempting `NUR`
       (which drove 10/17 Spring `P2 Y2` empty-step fills) helps or is unnecessary noise.
     - Verify `KAZ 201 2L`'s total climb across its 6 consecutive empty slots (`P1 Y3` to `P2 Y1`)
       stays `<= 0.30` (proportional) or `<= 0.36` (flat), and record the exact curves for
       `KAZ 313 2S`, `KAZ 201 2L`, `KAZ 350 1S`, `WCS 210/ASC 200 11L`, and `WCS 150/ASC 100 1L`.
   - Record raw, calibrated, pre-damped, and final `p_full` in `diagnostics.csv` (keeping existing
     columns compatible with ticket 08).
8. **Backtest bootstrap & clean baseline comparison (`build.py` / `model.py`)**:
   - Add a 2,000-draw course-grouped bootstrap diff in `seatwatch forecast backtest` (comparing
     v8 against **grade-masked shipped v7** on identical clean pre-registration test rows for Fall
     2026 and Spring 2026 masked; report Chronological Fall 2025 -> Spring 2026 without gating it).
   - Also print clean-population `usually fills by` (`C = 0.5`) hit rates side-by-side for
     grade-masked v7 vs v8.
9. **Lock Decision 8 `VERDICT_THRESHOLDS` & emit JSON metadata (`verdicts.py`, `build.py`)**:
   - Re-run the Decision 8 grid (FR `<= 10%`, likely-full precision `>= 75%` on Fall 2026, Spring
     2026 masked, and Chronological, pooled and per round group) on the final clean v8 predictions.
   - Also inspect the band immediately below `A` (e.g. `[A - 0.05, A)`) in Round 1 and Rounds 2–3
     so pooled FR does not hide a 30%+ full rate right below the `likely open` cutoff (review M3).
   - **Lock** `VERDICT_THRESHOLDS` in `forecast/verdicts.py`, update `tests/forecast/test_verdicts.py`
     and `spec.md` Decision 8 if any cutoff moves, and paste the full clean verdict table in Comments.
   - Emit **required** `"thresholds": {"1": [a1, b1], "2": [a2, b2], "3": [a3, b3], "fillsBy": c}`
     at the top level of `data/forecasts/<slug>.json`, and emit a short per-course **`tiersDigest`**
     (first 12 hex chars of SHA-256 over canonical serialized `tiers` + `permission` used at build
     time) on every course entry so ticket 03's site build can detect post-build priority edits
     (`tiersChanged`, Decision 24).
10. **Spring 2027 rebuild (`model: "v8"`)**:
    - Run `seatwatch forecast build --semester "Spring 2027" --replace` on the owner's laptop,
      record both SHA-256 hashes (this serves as the fallback build for ticket 07 if Dec 16 fails
      sanity checks), and verify JSON stays under 250 KB raw.

## Done when

- **Relative clean backtest gate** (`uv run --group forecast seatwatch forecast backtest`,
  pre-reg test rows, `SP2026` grades masked): beats **grade-masked shipped v7** (`0.1342` Fall /
  `0.1386` Spring) on **both** independent test terms (Fall 2026 and Spring 2026 masked) in Brier
  and AUC, with 2,000-draw course-grouped bootstrap `[5%, 95%]` intervals printed in Comments
  (Chronological Fall 2025 -> Spring 2026 reported for reference, not gated).
- **Decision 8 clean verdict gate:** locked `VERDICT_THRESHOLDS` passes FR `<= 10%` and likely-full
  precision `>= 75%` across Fall 2026, Spring 2026 masked, and Chronological (full verdict table
  plus boundary-band check pasted in Comments).
- **Spring 2027 sanity:** `KAZ 313 2S` `P1 Y1 <= 0.05`, `KAZ 201 2L` total climb across its 6 empty
  slots (`P1 Y3` to `P2 Y1`) `<= 0.36` (and max single empty step `<= 0.06`), every `o_only`
  section emits a `history` or `new` reason, no `popular` reason has `p_n < 2`, `thresholds` and
  per-course `tiersDigest` are present, and raw JSON stays under 250 KB.
- **Unit & regression tests:** fixture tests cover pre-open cutoff (`opening - 1 min`), pre-opening
  `typ`, `SP2026` grade masking, stochastic `max_features=0.4`, `<n> year UG <SCHOOL> Undeclared`
  keeping `year` (`round_cases.json:42-43` updated), unified cross-list alias lookup across
  rules/pools/forecast output, `NaN`-preserving `pool_ahead_*`, `o_only` reasons, `popular`
  `p_n >= 2`, empty-step damping, `tiersDigest`, and required `thresholds` in JSON.
- `make check-fast` and `uv run --group forecast pytest tests/forecast` green; dev-only sync still
  installs no sklearn/pandas (spec criterion 3).

## Comments
