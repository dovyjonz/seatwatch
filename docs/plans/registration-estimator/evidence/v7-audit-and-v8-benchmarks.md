# Registration estimator: v7 audit & v8 signal hunt (2026-12-09 to 2026-12-10)

Audit of shipped v7 (`c05ff204` / `3fbc55c0`, bookmark `estimator-run`) and controlled signal
experiments across all local SeatWatch data. No production code or handbook PDFs were modified
during this research; diagnostic scripts live in the session scratchpad and every finding below
is reproducible from `data/*.db`, `data/estimator/`, `data/priorities/spring-2027/latest.json`,
and `output/estimator/bt/plans{2024,2026}.csv`.

## 1. v7 Audit: Leakage & Correctness Bugs

1. **`late_added` future leakage** (`src/seatwatch/forecast/labels.py:79-99`, `features.py:227-229`):
   - 40–57 sections per term added *after* registration opens (median `days_listed` = `-13` to `-31`)
     are retained in training rows, target-term `t_cap`/`t_n`, and backtest evaluation with
     trivially `0` labels and future-leaking `late_added=1` / `days_listed<0`.
   - Inflates v7 backtest metrics by **+0.008–0.012 AUC** and **-0.005–0.007 Brier**, and masks a
     Decision 8 violation on Fall 2026 Rounds 2–3 false reassurance (**10.2%** clean vs reported **8.1%**).
   - **Required fix:** Exclude `late_added == 1` (`first_seen >= opening_time`) from target-term
     rows, target-term `t_cap`/`t_n`, training labels, backtest evaluation, and forecast outputs.
     **Keep** all past-term sections in historical lookup tables (removing them from history drops
     instructor match coverage and hurts accuracy).
2. **`days_listed` term-ID artifact** (`features.py:346-347`):
   - Nearly constant per term (`-1` Sp25, `4` Fa25, `11` Sp26, `2` Fa26, `21` Sp27), acting as a
     term-ID proxy that fails out-of-time. Dropping `days_listed` + `late_added` alone improves
     Spring 2026 (`0.1373 -> 0.1353`) and Chronological (`0.1559 -> 0.1535`), while slightly
     hurting Fall 2026 (`0.1342 -> 0.1357`). Note: keeping historically late rows in *training*
     (without the dropped columns) gave `0.1535` on Chrono (better than `W3`'s `0.1550`), so
     ticket 10 tests keeping vs dropping late rows from training while always excluding them from
     scoring, target `t_cap`/`t_n`, and built forecasts.
3. **`SP2026` grade leak in masked Spring 2026 backtest** (`features.py:358-387`):
   - `with_grades` filters only by `GRADE_PUBLICATION[t] < opening(term)`. In the masked Spring
     2026 split, Fall 2026 training rows still received `SP2026` grades (published `2026-07-30`),
     leaking `+0.0022` AUC / `-0.0013` Brier (masking it alone moves shipped v7 on clean Spring
     2026 rows from `0.1373` to `0.1386`).
   - `GRADE_PUBLICATION` is also hardcoded through `SP2026` and stops updating after Spring 2026.
4. **`SEEDS = (0, 1, 2)` is a complete no-op** (`model.py:19-57`):
   - `HistGradientBoostingClassifier` with `early_stopping=False`, `max_features=1.0`, and
     `n < 200_000` is bit-for-bit deterministic across `random_state` (`max |diff| = 0.0`).
   - Setting `max_features=0.4` with 10 seeds (`tuple(range(10))`) activates genuine feature
     subsampling and variance reduction.
5. **Minor bugs found in code inspection (verified by cross-family review):**
   - `src/seatwatch/priorities/rules.py:121-124`: `"<n> year UG <SCHOOL> Undeclared"` drops `year`
     (`year = None`), affecting **17 rules in 17 Spring 2027 courses** (all `1 year UG SSH Undeclared`).
     Note: redesign ticket 28 (`28-priorities-pipeline.md:38`) and `round_cases.json:42-43`
     originally specified dropping `year`, so fixing this is a deliberate rule update requiring
     edits to `round_cases.json:42-43` and regenerating `latest.json`.
   - `src/seatwatch/forecast/features.py:170-174` (`rules_by_key`), `pools.py:106-111`, and
     `build.py:411`: key only by first code, missing cross-list order flips (`SMG 200/ECON 220`,
     `ASC 100`). Worse, `features.py:318-320` sums missing pools to **`0`**, producing false
     zero-ahead rows on all 63 unlisted sections across the three terms. Fix aliases once across
     rules/pools/forecast output and keep missing pools `NaN`.
   - `src/seatwatch/forecast/build.py:305-306`: breaks out of `_facts` on `prefix == "o_"` without
     appending `history` or `new`, leaving 21 other-season-only Spring 2027 sections with neither.
   - `src/seatwatch/forecast/build.py:349`: emits the `popular` reason ("usually fill in round 1")
     when `p_R2 >= 0.5` even at `p_n == 1` (2 of 305 cases); should require `p_n >= 2`.
   - `features.py:349-350`: `p1_pool` and `p1_pool_per_seat` duplicate `pool1` / `g_pool1` after
     ticket 01 unified pools.
   - `labels.py:81,86`: late-added cutoff is `opening - 1 min` (not `opening`), and `typ` takes
     the section's *last* observed value (small lookahead; should use pre-opening `typ`).
6. **Error structure & Round 1 `likely full` root cause:**
   - 68–69% of Brier error is course-level, 31–32% within-course; single-section AUC is `0.892–0.900`
     vs multi-section `0.825–0.828`.
   - Spring 2026 Round 1 `likely full` missed the 75% precision gate solely because 24 `KAZ 3xx`
     sections moved from `P1 Y2` to 3 minutes into `P1 Y1` (non-KAZ `p >= 0.9` in Spring 2026
     `P1 Y1` was 17/18 = 94.4% full).

## 2. Spring 2027 Priority Shift & Empty-Slot Law

- In `data/priorities/spring-2027/latest.json` (9 Dec; matches 6 Dec PDF except 3 newly added
  courses `LING 261`, `PETE 410`, `PHIL 370`, 0 Tier-1 edits):
  - **47.1%** of sections have a single-year Tier 1 (vs **27.8%** in Spring 2026).
  - **51.1%** have `list_changed == 1`.
- **Empirical empty-slot fill rate** (Fall 2025, Spring 2026, Fall 2026; open non-permission
  courses in the PDF):
  - When `pool_step_j == 0` (zero newly eligible students in the window before slot `j`):
    observed fill probability is **0.0%–3.7%** across most short windows (`<= 24h`), vs
    **15%–40%** when `pool_step_j > 0`, with two important real-world exceptions:
    - Spring 2026 `P2 Y2` is **8.2%** (17 of 208; 10 of those 17 are `NUR` nursing sections,
      consistent with block enrollment), and Fall 2026 `P3` is **4.6%** (11 of 238).
    - Fall's 7-day `P1 Y2 -> P1 Y1` gap is **6.5%–10.0%** (Spring's 2-hour gap is **1.0%**).
- **Shipped v7 fails this law:** 233 empty-slot probability jumps `>= 0.10` on Spring 2027
  (max `+0.698` on `KAZ 201 2L`) and 6 zero-ahead `P1 Y1` predictions `>= 0.15` (max `0.374` on
  `KAZ 313 2S`). Adding `pool_step_*` tree features alone (`W2`) only lowers this from 233 to 197
  because 8 independent cumulative classifiers still anchor to historical slot curves when
  priority years shift.

## 3. Clean Pre-Registration Benchmarks (`late_added == 0`, `SP2026` Grades Masked)

**Important evaluation note (2026-12-10 cross-family review):** There are only **two independent
test terms** (Fall 2026 and Spring 2026). Spring-masked and Chronological score the exact same
Spring 2026 labels, and Chronological trains on Fall 2025 only (every `s_*` feature is NaN in
training). Per spec §3.2.2, Chronological is **reported only, not gated**, and Spring 2027
(ticket 08) is the only true prospective holdout. Furthermore, **grade-masked shipped v7**
(`0.1342 / 0.1386 / 0.1559` on clean pre-reg test rows, keeping late rows in training) is a
stronger baseline than `v7 clean` (`0.1350 / 0.1401 / 0.1573`, which dropped late rows from
training); against shipped v7, undamped `5b` and `5b+RF` Brier CIs include 0. All ticket 10 gates
therefore compare against **grade-masked shipped v7**.

Columns report **Mean Brier / Mean AUC / Mean LogLoss** across the 8 slots (`P1 Y3`…`P3`).
`FEATS_CORE` (`5b`) = clean base (without `days_listed`, `late_added`, `p1_pool`, `p1_pool_per_seat`,
`n_prereq`, `max_prereq_level`) + per-slot `pool_step_*` + capacity structure (`cap_share`,
`is_tiny_cap` (`cap0 <= 5`), `course_min_type_cap`, `cap_vs_limiting`, `course_n_types`) +
Empirical-Bayes (`k = 5`) and within-course relative instructor popularity (`eb_p_*`,
`rel_cur_eb_p_*`) + 4 slot-specific continuous fill history columns per slot (`s_h_fill_<s>`,
`s_c_fill_<s>`, `o_h_fill_<s>`, `s_proj_crs_<s>`).

| Config | Fall 2026 | Spring 2026 (masked) | Chrono (Fa25→Sp26, report only) | Decision |
| --- | --- | --- | --- | --- |
| `v7 shipped` (clean test rows, unmasked grades) | 0.1342 / — / — | 0.1373 / — / — | 0.1559 / — / — | Reference (`task-242`) |
| **`v7 shipped` (clean test rows, grades masked)** | **0.1342** / — / — | **0.1386** / — / — | **0.1559** / — / — | **Primary v7 baseline** |
| `0.` v7 clean (late dropped from train, 1s HGB) | 0.1350 / 0.8641 / 0.409 | 0.1401 / 0.8555 / 0.426 | 0.1573 / 0.8247 / 0.470 | Weaker ref |
| `1.` `5b` (`FEATS_CORE` + HGB `mf=0.4`, 5s) | 0.1321 / 0.8686 / 0.398 | 0.1356 / 0.8639 / 0.413 | 0.1567 / 0.8294 / 0.469 | Keep (core) |
| `5d.` `5b` (10s) + 25% RF | 0.1318 / 0.8697 / 0.396 | 0.1354 / 0.8644 / 0.410 | 0.1567 / 0.8307 / 0.467 | Drop RF (only 0.0001–0.0004) |
| `A1.` `5b` + priority shift & audience (full) | 0.1335 / 0.8655 / 0.401 | 0.1359 / 0.8635 / 0.413 | 0.1556 / 0.8324 / 0.466 | Drop (hurts Fall) |
| `A2.` `5b` + priority shift & aligned hist only | 0.1325 / 0.8672 / 0.399 | 0.1357 / 0.8637 / 0.413 | 0.1565 / 0.8290 / 0.469 | Drop (neutral) |
| `B1.` Conditional Hazard HGB only (`5b+A2`) | 0.1407 / 0.8542 / 0.422 | 0.1444 / 0.8455 / 0.434 | 0.1661 / 0.8080 / 0.500 | Drop |
| `B2.` 70% Cum + 30% Cond Hazard (`5b`) | 0.1326 / 0.8673 / 0.399 | 0.1374 / 0.8604 / 0.416 | 0.1586 / 0.8262 / 0.476 | Drop |
| `C.` `5b` + richer grades (`%A`, std, W, rel) | 0.1317 / 0.8694 / 0.397 | 0.1361 / 0.8640 / 0.414 | 0.1580 / 0.8282 / 0.472 | Drop (hurts Chrono/Sp) |
| `D.` `5b` + Handbook Plans × Census + CohortYoY | 0.1311 / 0.8698 / 0.395 | 0.1361 / 0.8630 / 0.415 | 0.1562 / 0.8283 / 0.468 | **Defer post-Sp27** (failed both-dir keep rule: hurt Sp +0.0005; untested w/ full plans) |
| `E.` `5b` + prof load & fill-curve shape | 0.1326 / 0.8665 / 0.400 | 0.1355 / 0.8635 / 0.414 | 0.1569 / 0.8278 / 0.469 | Drop (noisy) |
| `F.` `5b` + PDF credits & title flags | 0.1320 / 0.8685 / 0.397 | 0.1357 / 0.8635 / 0.413 | 0.1564 / 0.8296 / 0.468 | Drop (negligible) |
| `G.` `5b` + pre-reg XLS schedule / times | 0.1378 / 0.8582 / 0.412 | 0.1359 / 0.8630 / 0.414 | 0.1550 / 0.8292 / 0.464 | Drop (severe Fall overfit) |
| `H.` `5b` + dept × level × year competing cap | 0.1319 / 0.8692 / 0.397 | 0.1366 / 0.8611 / 0.416 | 0.1632 / 0.8159 / 0.488 | Drop (hurts Sp/Chrono) |
| `I0.` `5b` + `zero_ahead_cap=0.05` only | 0.1333 / 0.8657 / 0.403 | 0.1356 / 0.8639 / 0.413 | 0.1567 / 0.8295 / 0.469 | Drop unguarded cap |
| **`I.` `5b` + empty-step (`0.06`) & zero-ahead (`0.05`)** | **0.1295 / 0.8713 / 0.394** | **0.1349 / 0.8673 / 0.411** | **0.1549 / 0.8326 / 0.464** | **Lean v8 blueprint** (no `D`, no RF) |
| `W1.` `5b + D` (10 seeds) | 0.1311 / 0.8698 / 0.395 | 0.1360 / 0.8629 / 0.415 | 0.1563 / 0.8280 / 0.469 | Reference only |
| `W2.` `W1` + 25% RF | 0.1307 / 0.8712 / 0.394 | 0.1358 / 0.8636 / 0.412 | 0.1562 / 0.8304 / 0.465 | Reference only |
| `W3.` `W2` + empty-step/zero-ahead damping | 0.1286 / 0.8734 / 0.392 | 0.1344 / 0.8681 / 0.409 | 0.1550 / 0.8327 / 0.463 | Reference only (within 0.0005–0.0009 of `I`) |
| `W4.` `W2` + Richer Grades `C` (no damping) | 0.1298 / 0.8726 / 0.392 | 0.1361 / 0.8644 / 0.413 | 0.1571 / 0.8294 / 0.469 | Drop (`C` hurts Chrono/Sp) |

**2,000-draw course-grouped bootstrap `[5%, 95%]` vs `0. v7 clean` (`+` = improvement):**

| Model | Fall 2026 | Spring 2026 (masked) | Chrono Spring |
| --- | --- | --- | --- |
| `W2` (`5b+D+RF`) | `dB +0.0043 [+0.0016, +0.0072]` · `dA +0.0069 [+0.0018, +0.0123]` | `dB +0.0044 [+0.0002, +0.0082]` · `dA +0.0079 [-0.0006, +0.0160]` | `dB +0.0012 [-0.0013, +0.0037]` · `dA +0.0059 [+0.0011, +0.0107]` |
| **`W3`** (`W2+damping`) | `dB +0.0064 [+0.0010, +0.0130]` · `dA +0.0087 [-0.0005, +0.0184]` | `dB +0.0058 [+0.0006, +0.0115]` · `dA +0.0122 [+0.0020, +0.0227]` | `dB +0.0025 [-0.0031, +0.0095]` · `dA +0.0080 [-0.0003, +0.0177]` |

## 4. Spring 2027 Before/After Sanity Audit

Slots: `[P1 Y3, P1 Y2, P1 Y1, P2 Y4+, P2 Y3, P2 Y2, P2 Y1, P3]`.

- **v7 shipped:** 233 empty-slot jumps `>= 0.10` (max `0.698`); 6 zero-ahead `P1 Y1 >= 0.15` (max `0.374`).
- **`W2` (`5b+D+RF`):** 197 empty-slot jumps `>= 0.10` (max `0.686`); 4 zero-ahead `P1 Y1 >= 0.15` (max `0.271`).
- **`W3` (`+damping`):** **0** empty-slot jumps `>= 0.10` (max `0.060`); **0** zero-ahead `P1 Y1 >= 0.15` (max `0.050`).

Representative courses:
- **`KAZ 313 2S`** (T1 = Y1 only; T2 = all):
  `v7=[.00, .01, .37, .90, .91, .94, .96, .96]` → `W3=[.01, .03, .05, .89, .91, .96, .97, .97]`.
- **`KAZ 201 2L`** (T1 = Y4 only; T2 = Y1 only; T3 = all):
  `v7=[.05, .14, .84, .87, .87, .87, .87, .91]` → `W3=[.10, .16, .22, .28, .34, .40, .46, .88]`.
  *Refinement for ticket 10:* flat additive `+0.06` still staircases `+0.36` across 6 consecutive
  empty slots on `KAZ 201 2L`; ticket 10 ablates proportional empty-step damping
  `p_j <= p_{j-1} + alpha * (1 - p_{j-1})` (`alpha` in `{0.02, 0.03, 0.04}`) and guards
  `zero_ahead_cap` on `p1_pool > 0` so Fall empty-T1 courses (`BIOL 120L`, `MATH 302`) are not
  over-clamped.
- **`KAZ 350 1S`** (T1 = Y4 only; T2 = all):
  `v7=[.48, .51, .51, .92, .92, .94, .96, .96]` → `W3=[.77, .78, .78, .84, .90, .96, .97, .97]`.

## 5. Academic Year & Cohort-Matched Handbooks (`D`)

Academic year runs **`Fall X -> Spring X+1 -> Summer X+1`** (owner, 2026-12-10).
For a target term `(season, year)`, academic-year start is `acad_year = year if season == "Fall" else year - 1`,
and a year-of-study `y` (`1..4`) cohort entered in **`entry_year = acad_year - (y - 1)`**:

| Term | `acad_year` | Y1 entry | Y2 entry | Y3 entry | Y4 entry |
| --- | ---: | ---: | ---: | ---: | ---: |
| Spring 2025 | 2024 | 2024 | 2023 | 2022 | 2021 |
| Fall 2025 / Spring 2026 | 2025 | 2025 | 2024 | 2023 | 2022 |
| Fall 2026 / Spring 2027 | 2026 | 2026 | 2025 | 2024 | 2023 |

In the benchmark above, only `plans2024.csv` and `plans2026.csv` existed, so Fall 2026 had `56.7%`
plan coverage (`-0.0010` Brier) while Spring 2026 had `47.3%` (3 of 4 cohorts proxied to 2024).
Redesign tickets `31` (2026, 2025) and `33` (2021–2024) extract the remaining study plans
(`src/seatwatch/handbooks/plans/<year>.csv`) in the same single pass as the handbook category tags.

## 6. Dead Ends Tested & Rejected (Do Not Repeat)

- Dumping all 41–51 continuous fill columns into every slot model (overfits Fall & Chrono; use only
  the 4 slot-specific fill columns per slot).
- Stacked 8-slot regularized logistic calibration (badly overfits OOF on Chrono: `0.1687 / 0.7977`).
- Logit-space PAV smoothing (neutral vs variance-weighted isotonic).
- Per-slot Conditional Hazard HGB (`B1`–`B3`: survival error compounding hurts all 3 splits).
- Pre-reg XLS meeting time / schedule features (`G`: overfits Fall `0.1378 / 0.8582`).
- Dept × Level × Year competing capacity (`H`: hurts Spring `0.1366` and Chrono `0.1632`).
- Removing `late_added` rows from *past history lookup tables* (hurts instructor match coverage).

## 7. Damping Ablation, Decision 8 Thresholds & Presentation Audit (2026-12-10)

Ran `exp6_thresholds_v8.py` on `W2` (`5b + D + 10-seed HGB + 25% RF`) across the three clean
pre-registration splits (`late_added == 0`, `SP2026` grades masked):

### 7.1 Damping ablation (`Fall 2026 | Spring 2026 masked | Chrono`: Brier / AUC / LL)

| Damping variant | Fall 2026 | Spring 2026 (masked) | Chrono |
| --- | --- | --- | --- |
| `v7 clean` | 0.1350 / 0.8641 / 0.409 | 0.1401 / 0.8555 / 0.426 | 0.1573 / 0.8247 / 0.470 |
| `W2 raw` (no damping) | 0.1307 / 0.8712 / 0.394 | 0.1358 / 0.8636 / 0.412 | 0.1562 / 0.8304 / 0.465 |
| `W3 flat=0.06, za=0.05` (unguarded) | 0.1286 / 0.8734 / 0.392 | **0.1344 / 0.8681 / 0.409** | **0.1550 / 0.8327 / 0.463** |
| `prop=0.04, za=0.05` guarded (`p1>0`) | 0.1274 / 0.8766 / 0.387 | 0.1362 / 0.8649 / 0.413 | 0.1563 / 0.8307 / 0.464 |
| `prop=0.03, za=0.05` guarded (`p1>0`) | 0.1275 / 0.8766 / 0.387 | 0.1370 / 0.8632 / 0.416 | 0.1571 / 0.8287 / 0.467 |
| `flat=0.03, za=0.05` guarded (`p1>0`) | **0.1273 / 0.8768 / 0.386** | 0.1366 / 0.8639 / 0.415 | 0.1572 / 0.8285 / 0.469 |

Key takeaways (updated after 2026-12-10 cross-family review):
- **Guarded `0.05–0.06` has not been run yet** (`exp6` ran unguarded `flat=0.06` and guarded
  `0.02–0.04`). The `pool1 > 0` guard affects 16 Fall 2026 sections and **0** Spring 2026 / Spring
  2027 sections; once empty-step damping is on, `zero_ahead_cap=0.05` moves Fall by only `0.0001`
  (`0.1276 -> 0.1275`) and Spring/Chrono by `0.0000`.
- **Over-tight empty-step damping (`0.02–0.03`)** wins Fall 2026 (`0.1273`) but hurts Spring 2026
  (`0.1370` vs `0.1344`; `prop=0.03` bootstrap vs `v7 clean`: Fall `dB +0.0076 [+0.0011, +0.0160]`,
  Spring **`dB +0.0033 [-0.0027, +0.0095]`**, Chrono `dB +0.0004 [-0.0062, +0.0082]`) and pushes
  Spring R2–3 FR to `12.1%` at `A=0.20`, because tight clipping trusts the earlier slot and
  propagates any early underestimate forward across empty slots (and Spring `P2 Y2` has an 8.2%
  empty-step fill rate driven by `NUR` block enrollment). Ticket 10 therefore ablates **guarded
  flat `{0.05, 0.06}` and proportional `{0.05, 0.06}`** on the Lean v8 (`5b`) stack (dropping
  `0.04`) and checks whether `NUR` should be exempt.

### 7.2 Decision 8 Verdict Thresholds on Clean Pre-Reg v8 (`prop=0.03` guarded vs `v7 clean`)

- **Clean `v7` fails current Decision 8 thresholds:** Fall 2026 R2–3 `FR = 10.2%` (>10%),
  Chrono R2–3 `Prec = 74.8%` (<75%).
- **Round 1 on v8:**
  - `A = 0.25`: pooled `FR = 3.6% / 5.1% / 6.2%`, **however** the `[0.15, 0.20)` band just below
    `A` fills **30% / 33% / 36%** of the time (masked by near-zero sections). Ticket 10 checks
    the band immediately below `A` when locking Round 1 `A`.
  - `likely full` (`B`) still tops out at `74.2%` (`B=0.80`) / `74.6%` (`B=0.85`) on Spring 2026
    and `68.5% / 70.6%` on Chrono (Fall is `93.2% / 91.0%`). **Round 1 stays `(A, None)`.**
- **Rounds 2–3 on v8:**
  - `B = 0.75` precision rises to **`89.8% / 84.2% / 76.7%`** (vs `v7 clean` `86.1% / 81.5% / 74.8%`).
    `B = 0.75` stays the right cutoff (`B = 0.70` is `73.6%` on Chrono).
  - Under `prop=0.03`, `A = 0.20` had `FR = 8.8%` on Fall but `12.1% / 12.7%` on Spring/Chrono;
    `A = 0.15, B = 0.75` passed all three (`FR = 5.6% / 5.9% / 8.5%`, definite share `44.1%`).
    Ticket 10 locks final `VERDICT_THRESHOLDS` on the final Lean v8 (`~0.05–0.06`) stack directly
    (no Dec 16 deferral).
- **`Usually fills by` (`C = 0.5`) on clean pre-reg v8:**
  - Exact-slot hit rate ("full at, open before"): Fall `44.9%`, Spring `43.6%`, Chrono `37.6%`.
  - Full-at-slot rate: Fall `66.1%`, Spring `63.5%`, Chrono `55.3%`. `C = 0.5` remains best.
  - *(Note: do not compare directly to ticket 02's `34.3% / 31.1%` figures, which included late
    sections; ticket 10 computes clean-population v7 vs v8 `fills by` side-by-side.)*
- **Wide `risky` bucket diagnostic:** `risky` spans `45%–53%` of R2–3 rows (`~46%` full) and
  includes `p >= 0.80` Round 1 bottlenecks (`93%` full on Fall, `74%` on Spring). Splitting by
  `p < 0.50` vs `p >= 0.50` separates observed full rates (`~38–40%` vs `~54–64%`), communicated
  in the UI with two clear states: `often full by the time your slot opens` (`fillsBy <= your_slot`)
  vs `usually still open at your slot, fills later` (`fillsBy > your_slot`), plus `usually has seats`.
