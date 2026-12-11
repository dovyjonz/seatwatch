# 10: Model v8 (lean) — leakage fixes, core signals, priority damping and locked thresholds

Status: resolved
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

**2026-12-11 — Lean v8 ablations and clean backtest.**
The shipped v7 code was run before editing, with the `SP2026` grade mask and the
common pre-registration evaluation rows. The baseline at `/private/tmp/e10/v7.csv`
has SHA-256 `402b1a996217996483135c8d1078adeb5cfd9f054158dc2095cfed0d43c17acb`.
The Fall and Spring comparisons use 893 and 922 sections, respectively.

The late-row comparison at the selected damping setting favored keeping late rows in
training, with mean Brier **0.131100** versus **0.132313** when dropped. Fall Brier
was 0.128642/0.127091 and Spring masked was 0.133558/0.137535 (keep/drop). Historical
lookup tables retain all sections. Target capacity counts and evaluation rows use
only sections observed before `opening − 1 minute`.

The table gives Brier/AUC with late training rows kept. Guarded proportional 0.06
with all departments had the lowest two-term mean Brier. A NUR exemption hurt
Fall Brier under all four damping variants. The zero-ahead cap is 0.05 when
the first-tier pool is positive.

| Damping | NUR exempt | Fall 2026 | Spring 2026 masked | Chronological |
| --- | --- | --- | --- | --- |
| flat 0.05 | no | 0.128763/0.873546 | 0.133690/0.870518 | 0.151630/0.837789 |
| flat 0.05 | yes | 0.129239/0.872664 | 0.133662/0.870258 | 0.151506/0.837988 |
| flat 0.06 | no | 0.128940/0.873396 | 0.133326/0.870974 | 0.151166/0.839126 |
| flat 0.06 | yes | 0.129424/0.872531 | 0.133419/0.870546 | 0.151139/0.839116 |
| proportional 0.05 | no | 0.128655/0.873687 | 0.133934/0.870251 | 0.151540/0.837957 |
| proportional 0.05 | yes | 0.129090/0.872814 | 0.133806/0.870199 | 0.151333/0.838325 |
| proportional 0.06 | no | 0.128642/0.873660 | 0.133558/0.870770 | 0.151118/0.839165 |
| proportional 0.06 | yes | 0.129086/0.872771 | 0.133571/0.870434 | 0.151005/0.839331 |

| Split | Mean Brier v7 → v8 | Mean AUC v7 → v8 | Brier gain [5%, 95%] | AUC gain [5%, 95%] |
| --- | --- | --- | --- | --- |
| Fall 2026 | 0.134222 → 0.128642 | 0.863481 → 0.873660 | +0.0056 [-0.0008, +0.0127] | +0.0102 [-0.0035, +0.0243] |
| Spring 2026 masked | 0.138617 → 0.133558 | 0.857646 → 0.870770 | +0.0051 [+0.0002, +0.0110] | +0.0131 [+0.0032, +0.0252] |
| Chronological | 0.155887 → 0.151118 | 0.828214 → 0.839165 | +0.0048 [-0.0008, +0.0117] | +0.0110 [+0.0009, +0.0216] |

Gain intervals use 2,000 paired course bootstrap draws. Both independent point
estimates pass. The Fall intervals include zero. Chronological is a reference split.

`Usually fills by` with C = 0.5, among sections with a predicted fill slot.

| Split | Full at predicted slot v7 → v8 | Exact first full slot v7 → v8 |
| --- | --- | --- |
| Fall 2026 | 294/457 (64.3%) → 285/426 (66.9%) | 183/457 (40.0%) → 194/426 (45.5%) |
| Spring 2026 masked | 260/475 (54.7%) → 272/447 (60.9%) | 163/475 (34.3%) → 174/447 (38.9%) |
| Chronological | 258/510 (50.6%) → 254/460 (55.2%) | 156/510 (30.6%) → 160/460 (34.8%) |

Decision 8 grid on the rounded reader-facing probabilities. Round 1 A = 0.15
avoids the high fill rates immediately below A = 0.20 (34.6% Fall, 28.4% masked
Spring and 34.1% chronological). No grid cutoff for Round 1 likely full met
75% precision in the chronological split. Rounds 2–3 A = 0.20 passes in each
split, while 0.25 fails on Fall and masked Spring. Rounds 2–3 B = 0.70 is the
lowest grid value that passes all splits. At B = 0.60, chronological precision
is 72.5%. All pooled and round-group gates pass.

Verdict shares show [section-slot observations / distinct sections / distinct courses].

| Split | Slot | Likely open | Risky | Likely full | False reassurance | Likely-full precision |
| --- | --- | --- | --- | --- | --- | --- |
| Fall 2026 | P1 Y3 | 87.9% [785/785/323] | 12.1% [108/108/87] | 0.0% [0/0/0] | 0.6% | — |
| Fall 2026 | P1 Y2 | 71.9% [642/642/248] | 28.1% [251/251/167] | 0.0% [0/0/0] | 0.9% | — |
| Fall 2026 | P1 Y1 | 53.2% [475/475/207] | 46.8% [418/418/216] | 0.0% [0/0/0] | 5.5% | — |
| Fall 2026 | P2 Y4+ | 35.2% [314/314/172] | 45.5% [406/406/170] | 19.4% [173/173/93] | 8.3% | 90.2% |
| Fall 2026 | P2 Y3 | 29.7% [265/265/139] | 50.1% [447/447/194] | 20.3% [181/181/98] | 7.5% | 87.8% |
| Fall 2026 | P2 Y2 | 26.3% [235/235/122] | 49.4% [441/441/208] | 24.3% [217/217/107] | 7.2% | 86.2% |
| Fall 2026 | P2 Y1 | 22.7% [203/203/103] | 51.2% [457/457/215] | 26.1% [233/233/121] | 6.4% | 86.3% |
| Fall 2026 | P3 | 17.0% [152/152/96] | 54.4% [486/486/212] | 28.6% [255/255/131] | 17.1% | 82.7% |
| Fall 2026 | Round 1 pooled | 71.0% [1902/785/323] | 29.0% [777/418/216] | 0.0% [0/0/0] | 1.9% | — |
| Fall 2026 | Rounds 2–3 pooled | 26.2% [1169/314/172] | 50.1% [2237/568/242] | 23.7% [1059/255/131] | 8.7% | 86.3% |
| Fall 2026 | All slots pooled | 43.0% [3071/785/323] | 42.2% [3014/700/323] | 14.8% [1059/255/131] | 4.5% | 86.3% |
| Spring 2026 masked | P1 Y3 | 89.4% [824/824/366] | 10.6% [98/98/85] | 0.0% [0/0/0] | 1.6% | — |
| Spring 2026 masked | P1 Y2 | 74.9% [691/691/288] | 25.1% [231/231/167] | 0.0% [0/0/0] | 3.0% | — |
| Spring 2026 masked | P1 Y1 | 58.9% [543/543/241] | 41.1% [379/379/223] | 0.0% [0/0/0] | 5.3% | — |
| Spring 2026 masked | P2 Y4+ | 36.8% [339/339/202] | 38.7% [357/357/158] | 24.5% [226/226/114] | 7.1% | 78.8% |
| Spring 2026 masked | P2 Y3 | 31.1% [287/287/173] | 42.5% [392/392/176] | 26.4% [243/243/123] | 6.6% | 78.6% |
| Spring 2026 masked | P2 Y2 | 26.7% [246/246/147] | 46.0% [424/424/195] | 27.3% [252/252/128] | 8.9% | 82.9% |
| Spring 2026 masked | P2 Y1 | 25.2% [232/232/140] | 46.2% [426/426/192] | 28.6% [264/264/140] | 8.6% | 84.1% |
| Spring 2026 masked | P3 | 21.6% [199/199/129] | 45.3% [418/418/199] | 33.1% [305/305/149] | 7.5% | 80.3% |
| Spring 2026 masked | Round 1 pooled | 74.4% [2058/824/366] | 25.6% [708/379/223] | 0.0% [0/0/0] | 3.1% | — |
| Spring 2026 masked | Rounds 2–3 pooled | 28.3% [1303/339/202] | 43.8% [2017/497/233] | 28.0% [1290/305/149] | 7.7% | 81.0% |
| Spring 2026 masked | All slots pooled | 45.6% [3361/824/366] | 36.9% [2725/665/336] | 17.5% [1290/305/149] | 4.8% | 81.0% |
| Chronological | P1 Y3 | 89.5% [825/825/367] | 10.5% [97/97/84] | 0.0% [0/0/0] | 2.9% | — |
| Chronological | P1 Y2 | 72.0% [664/664/269] | 28.0% [258/258/187] | 0.0% [0/0/0] | 3.3% | — |
| Chronological | P1 Y1 | 53.6% [494/494/218] | 46.4% [428/428/249] | 0.0% [0/0/0] | 4.7% | — |
| Chronological | P2 Y4+ | 29.9% [276/276/163] | 45.7% [421/421/190] | 24.4% [225/225/119] | 6.5% | 75.1% |
| Chronological | P2 Y3 | 23.0% [212/212/130] | 50.8% [468/468/210] | 26.2% [242/242/127] | 3.3% | 74.4% |
| Chronological | P2 Y2 | 18.8% [173/173/101] | 52.7% [486/486/233] | 28.5% [263/263/138] | 5.2% | 78.7% |
| Chronological | P2 Y1 | 16.9% [156/156/91] | 50.3% [464/464/222] | 32.8% [302/302/156] | 7.1% | 75.8% |
| Chronological | P3 | 13.0% [120/120/85] | 49.0% [452/452/219] | 38.0% [350/350/166] | 9.2% | 76.3% |
| Chronological | Round 1 pooled | 71.7% [1983/825/367] | 28.3% [783/428/249] | 0.0% [0/0/0] | 3.5% | — |
| Chronological | Rounds 2–3 pooled | 20.3% [937/276/163] | 49.7% [2291/577/261] | 30.0% [1382/350/166] | 6.0% | 76.1% |
| Chronological | All slots pooled | 39.6% [2920/825/367] | 41.7% [3074/761/370] | 18.7% [1382/350/166] | 4.3% | 76.1% |

Full rates immediately below A.

- Fall 2026. Round 1 pooled boundary [0.10, 0.15): 19/106 full (17.9%). Rounds 2–3 pooled boundary [0.15, 0.20): 52/235 full (22.1%).
- Spring 2026 masked. Round 1 pooled boundary [0.10, 0.15): 20/81 full (24.7%). Rounds 2–3 pooled boundary [0.15, 0.20): 63/294 full (21.4%).
- Chronological. Round 1 pooled boundary [0.10, 0.15): 27/139 full (19.4%). Rounds 2–3 pooled boundary [0.15, 0.20): 21/362 full (5.8%).

**2026-12-11 — Spring 2027 rebuild and sanity.** Re-parsed the December 9 PDF
for the build and `latest.json`. The same 433 courses are present in the priority
JSON with 17 corrected first-year Undeclared rules. The forecast has 857 sections,
all observed before the cutoff. Each of the 21 other-season-only sections emits
`history` or `new`. All 303 `popular` reasons have `p_n >= 2`. The locked thresholds
are present, and every course digest agrees with the regenerated priorities.
The JSON is **213,078 bytes**. Diagnostics record raw, calibrated, pre-damped and
final probabilities.

Final `p_full` in slot order `P1 Y3, P1 Y2, P1 Y1, P2 Y4+, P2 Y3, P2 Y2, P2 Y1, P3`.

| Section | Final diagnostic curve |
| --- | --- |
| KAZ 313 2S | `[0.00153460, 0.00955872, 0.05000000, 0.88512508, 0.89918659, 0.95175293, 0.96045760, 0.96045760]` |
| KAZ 201 2L | `[0.05198504, 0.10886594, 0.16233399, 0.21259395, 0.25983831, 0.30424801, 0.34599313, 0.80708510]` |
| KAZ 350 1S | `[0.71473661, 0.73185241, 0.74418730, 0.75953606, 0.77396390, 0.95225040, 0.96510797, 0.96510797]` |
| WCS 210/ASC 200 11L | `[0.00095844, 0.00150688, 0.02613592, 0.60435735, 0.60435735, 0.60435735, 0.60435735, 0.60435735]` |
| WCS 150/ASC 100 1L | `[0.56415428, 0.58656770, 0.58656770, 0.84445469, 0.84452345, 0.84533195, 0.84533195, 0.84533195]` |

KAZ 313 2S meets the P1 Y1 cap of 0.05. KAZ 201 2L climbs 0.29400809 across
its six empty steps, with a maximum step of 0.05688090.

| Untracked artifact | SHA-256 |
| --- | --- |
| `data/forecasts/spring-2027.json` | `53435dfa59594333b9adaeb7bfd657f99f6246a637b5d5ab8ccecf351e0f8346` |
| `data/forecasts/spring-2027.diagnostics.csv` | `fbfbeb80ef9589f70e23c2e2728aec8b8d14543ac5dba1b9bb1d25864b93ff05` |
| `data/priorities/spring-2027/latest.json` and `20261211T165115.json` | `3180c18d37c41a2cc502ad7b5b4acbb1c08cacd38629c09bd067257b2b268b13` |

**2026-12-11 — Verification.** `uv run --group forecast pytest tests/forecast tests/priorities`
passed with 87 tests and two optional frozen-reference comparisons skipped.
A fresh locked dev-only environment contained neither pandas nor scikit-learn,
and the CLI and forecast subcommand help passed. `make check-fast` passed
formatting, lint and types. Its only test failure was the sandbox denying
`127.0.0.1` bind in `test_runtime_registers_webhook_and_enforces_the_secret_header`.
With that test deselected, 695 tests passed and 16 skipped.

The final `seatwatch forecast backtest` reproduced the three paired comparisons
and verdict tables above. `seatwatch forecast build --semester "Spring 2027"
--replace` produced the audited JSON and diagnostics hashes.

**2026-12-11 — Review and landing.** A cross-family review reproduced the leakage
fixes, metrics, intervals and hashes and found no blocking defects. Accepted limits:

- The Fall gain interval includes zero (estimated probability of a gain 91%). Fall P3
  has 17.1% false reassurance, above the 10% target that applies to pooled rounds 2–3
  (v7 was 23.9%). BUS 101 accounts for 12 of its 26 cases.
- Late-added training rows can have no `t_cap` (62 of 144) and still enter calibration,
  as in the ablation above. Revisit after Spring 2027.
- A catalog course `A/B` whose PDF lists `A` and `B` separately, with no joint row,
  resolves to `A` only. No course is affected today.

Tests removed as obsolete: the v5 rank-correlation and v5/v6 score checks in
`test_model_reference.py`, and the frozen v5 pool comparison in
`test_priority_pool_reference.py`. The history-leakage, JSON size and Spring 2027
history checks stay and pass on v8 with the local registrar data.
