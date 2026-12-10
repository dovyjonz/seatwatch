# 10: Model v8 — leakage fixes, core signals, priority damping and handbook plans

Status: ready-for-agent
Blocked by: 02 (resolved); soft enhancement from redesign 31 & 33 (handbook study plans — does not block starting, see item 4)
Size: subtle
Touches: `src/seatwatch/forecast/` (`labels.py`, `features.py`, `model.py`, `build.py`, `verdicts.py`, `pools.py`), `src/seatwatch/priorities/rules.py`, `src/seatwatch/handbooks/plans/` (seed `2024.csv`, `2026.csv` only if redesign 31 hasn't created them yet), `tests/forecast/`, `tests/priorities/`, `tests/fixtures/priorities/round_cases.json`, `docs/operations.md`
Milestone: E1b

## Work

Spec §3.2, Decision 8, Decision 23, and `evidence/v7-audit-and-v8-benchmarks.md`. Upgrade the
forecast pipeline from v7 (`c05ff204`) to **v8**, fixing the audit's leakage and correctness bugs
and shipping the validated `W3` improvements. Do **not** OCR or parse handbook PDFs in this
ticket (that lives in redesign tickets 31 and 33).

### 1. Leakage and correctness fixes (always ship)

1. **Exclude post-open `late_added` sections from target-term frames & training labels**
   (`labels.py`, `features.py`, `build.py`):
   - Sections with `first_seen >= opening_time` (`late_added == 1`) must be excluded from
     target-term feature frames, target-term `t_cap`/`t_n`, training labels, backtest evaluation,
     and built forecasts.
   - **Keep** all past-term sections (including historically late-added ones) in the history lookup
     tables so instructor/course matching coverage does not drop.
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
     multi-seed averaging is genuinely stochastic.
5. **Fix the four minor parser/lookup/reason bugs:**
   - `src/seatwatch/priorities/rules.py:121-124`: keep `year` on `"<n> year UG <SCHOOL> Undeclared"`
     rules instead of clearing `year = None` (fixes 42 Spring 2027 rules; add regression case to
     `tests/fixtures/priorities/round_cases.json` and `tests/priorities/`).
   - `src/seatwatch/forecast/features.py` (`rules_by_key`): index cross-listed course rules on all
     `/`-split codes (preserving full-code priority) so order-flipped aliases (`SMG 200/ECON 220`,
     `ASC 100`) resolve their rules.
   - `src/seatwatch/forecast/build.py:305-306`: when a section has only other-season history
     (`o_tier > 0`, no `s_`/`s2_`), emit either a `history` reason for that other-season term or a
     `new` reason (do not break with an empty reason list on the 21 `o_only` Spring 2027 sections).
   - `src/seatwatch/forecast/build.py:349`: require `row.p_n >= 2` (in addition to `row.p_R2 >= 0.5`)
     before emitting the `popular` reason.

### 2. Validated v8 features, ensemble & priority-aware damping

6. **`FEATS_CORE`** (`features.py`, `labels.py`):
   - Per-slot `pool_step_<slot>` (newly eligible students entering right before each slot, matching
     `AHEAD_COLUMNS`).
   - Capacity structure: `cap_share`, `is_tiny_cap`, `course_min_type_cap`, `cap_vs_limiting`,
     `course_n_types`.
   - Empirical-Bayes smoothed instructor popularity (`eb_p_R1Y3`, `eb_p_R1Y2`, `eb_p_R1Y1`,
     `eb_p_R2Y4`, `eb_p_ALL`) and within-course relative instructor popularity (`rel_cur_eb_p_R1Y1`,
     `rel_cur_eb_p_R2Y4`, `rel_cur_eb_p_ALL`).
   - **Slot-specific** continuous fill history (exactly 4 columns per slot model:
     `s_h_fill_<s>`, `s_c_fill_<s>`, `o_h_fill_<s>`, `s_proj_crs_<s>`; do **not** pass all 8 slots'
     fill columns to every slot model).
7. **Cohort-matched Handbook Study Plans × Census + CohortYoY (`D`)**:
   - Read recommended study plans from `src/seatwatch/handbooks/plans/<year>.csv`
     (`handbook_year, program, study_year, term, course, source_page`) via a plain-Python loader
     (shared with redesign tickets 31 & 33 when present). If only `output/estimator/bt/plans2024.csv`
     and `plans2026.csv` exist locally when this ticket runs, seed `src/seatwatch/handbooks/plans/2024.csv`
     and `2026.csv` in that exact schema; do not parse PDFs here.
   - Compute cohort entry year using **`Fall X -> Spring X+1 -> Summer X+1`**:
     `acad_year = year if season == "Fall" else year - 1`; for study year `y in 1..4`,
     `entry_year = acad_year - (y - 1)`. Pick `entry_year` if present in `plans/`, else nearest
     available parsed plan year (so when redesign 31 & 33 land `2021`–`2025`, v8 uses them
     automatically with zero code changes).
   - Compute `sigD_in_plan`, `sigD_n_plans`, `sigD_rigidity`, `sigD_plan_per_seat`,
     `sigD_plan_share_p1`, `sigD_plan_yoy`, `sigD_plan_mismatch`, `sigD_cohort_yoy`, plus
     slot-specific `sigD_plan_ahead_<s>` (aligned with priority tiers × census).
   - If `plans/` has no files (e.g., minimal fixture tests), degrade gracefully to NaN without error.
8. **Ensemble (`model.py`)**:
   - Blend **75%** 10-seed HGB (`max_features=0.4`) + **25%** `RandomForestClassifier` per slot
     (inside course-grouped 5-fold OOF for calibration and in final fitting). Keep the v7
     smoothing → per-slot logistic calibration → variance-weighted monotone smoothing chain.
9. **Priority-aware empty-step damping (`model.py`, `build.py`)**:
   - Applied after monotone smoothing, for non-permission courses present in the priority PDF
     (`in_prio == 1` and `permission == 0`):
     - When `pool_step_j == 0` (`AHEAD_COLUMNS[j] == 0`) and the elapsed window before slot `j` is
       `<= 24h` (excluding Fall's 7-day `P1 Y2 -> P1 Y1` gap), damp the probability jump `p_j - p_{j-1}`.
     - Ablate proportional damping `p_j <= p_{j-1} + alpha * (1 - p_{j-1})` (`alpha` in
       `{0.04, 0.05, 0.06}`) vs flat `max_empty_jump` (`{0.05, 0.06}`) on the clean backtest
       (evidence §7.1 showed `0.02–0.03` over-damps Spring 2026's regenerated PDF and real-world
       mid-reg tier edits, whereas `~0.05–0.06` beats `W2` and `v7 clean` on all 3 splits while
       still cutting `KAZ 201 2L`'s hallucinated `+0.70` jump).
     - Apply `zero_ahead_cap = 0.05` when `pool_ahead_j == 0` **and** `p1_pool > 0` (guarded so
       empty-Tier-1 courses like Fall's `BIOL 120L` / `MATH 302` are not over-clamped, while
       single-year-Y1 courses like `KAZ 313 2S` clamp cleanly at `P1 Y1`).
   - Record raw, calibrated, pre-damped, and final `p_full` in `diagnostics.csv` (keeping existing
     columns compatible with ticket 08).
10. **Decision 8 verdict-threshold verification & JSON emission (`verdicts.py`, `build.py`)**:
    - Emit `"thresholds": {"1": [a1, b1], "2": [a2, b2], "3": [a3, b3], "fillsBy": c}` in the
      forecast JSON (Decision 24) so `read.py` and `forecast.mjs` never drift from `verdicts.py`.
    - Re-run the Decision 8 grid (FR `<= 10%`, likely-full precision `>= 75%` across all 3 clean
      pre-registration evaluations, pooled and per round group) on the clean v8 predictions and
      record the full table in Comments. Treat the resulting `VERDICT_THRESHOLDS` as **provisional**
      until redesign 31 & 33 land the remaining 2021–2025 handbook study plans (Spring 2026 is the
      binding split for both Round 1 `B` and Rounds 2–3 `A`, and lacked 2022/2023/2025 plans);
      final numeric cutoffs are locked on the full-handbook backtest right before ticket 07's build.
11. **Spring 2027 rebuild (`model: "v8"`)**:
    - Run `seatwatch forecast build --semester "Spring 2027" --replace` on the owner's laptop
      (using the latest pre-reg priority PDF in `data/estimator/priorities/`), bump `"model": "v8"`,
      record both SHA-256 hashes, and paste the Spring 2027 empty-slot sanity audit (`KAZ 313 2S`,
      `KAZ 201 2L`, `KAZ 350 1S`, `WCS 210/ASC 200 11L`, `WCS 150/ASC 100 1L`).

## Done when

- **Clean backtest gate** (`uv run --group forecast seatwatch forecast backtest`, pre-reg sections
  only, `SP2026` grades masked): beats clean v7 baseline (`0.1350` Fall / `0.1401` Spring /
  `0.1573` Chrono Brier) in **all three** evaluations, achieving mean Brier `<= 0.1300` Fall 2026,
  `<= 0.1355` Spring 2026 (masked), and `<= 0.1560` Chrono, with strictly positive `[5%, 95%]`
  course-grouped bootstrap Brier improvement on both Fall 2026 and Spring 2026.
- **Decision 8 clean verdict gate:** `VERDICT_THRESHOLDS` passes FR `<= 10%` and likely-full
  precision `>= 75%` on all three clean pre-registration evaluations (full table pasted in Comments).
- **Spring 2027 sanity:** `0` empty-slot probability jumps `>= 0.10` across `in_prio == 1,
  permission == 0` sections; `0` zero-ahead `P1 Y1` predictions `>= 0.15` (when `p1_pool > 0`);
  no staircase artifact on `KAZ 201 2L`; every `o_only` section emits a `history` or `new` reason;
  no `popular` reason with `p_n < 2`; JSON stays under 250 KB raw.
- **Unit & regression tests:** fixture tests cover `late_added` exclusion (with past history kept),
  `SP2026` grade masking, stochastic `max_features=0.4`, `<n> year UG <SCHOOL> Undeclared` keeping
  `year`, cross-listed `rules_by_key`, `o_only` reason emission, `popular` `p_n >= 2`, cohort-year
  mapping (`Fall X -> Spring X+1 -> Summer X+1`), and empty-step damping.
- `make check-fast` and `uv run --group forecast pytest tests/forecast` green; dev-only sync still
  installs no sklearn/pandas (spec criterion 3).

## Comments
