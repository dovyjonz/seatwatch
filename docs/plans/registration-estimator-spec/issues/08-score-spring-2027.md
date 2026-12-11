# 08: Score the frozen Spring 2027 forecasts

Status: ready-for-agent
Blocked by: Spring 2027 round 3 data (from Fri 25 Dec 2026, after the owner syncs the DBs)
Size: pattern
Touches: `src/seatwatch/forecast/` (`score.py`), `src/seatwatch/main.py` (`forecast score`), `docs/plans/registration-estimator-spec/evidence/scoring.md`, `tests/forecast/`
Milestone: Score

## Work

- `seatwatch forecast score --semester "Spring 2027" FILE...`: accepts the research CSVs
  (`output/estimator/bt/forecast_spring_2027*.csv`, columns `p_full_R1Y3 …`) and the
  JSONs (v7 if archived, plus the shipped v8). It checks each file's sha256 against its `.sha256` or `evidence/frozen.md`
  before scoring, and refuses on a mismatch. It computes the real labels with ticket 02/10's
  label code, reporting **pre-registration sections (`late_added == 0`)** as the primary
  headline (and late-added sections separately so post-open sections do not distort metrics).
  Per slot, for every file: AUC, Brier, Brier skill against the
  training-term base rate and against copy-history, log loss, calibration intercept and
  slope, and reliability bins with counts. Intervals are course-bootstrap (5–95%,
  resampling courses, not sections).
- For the shipped forecast (v8) also:
  - the verdict table per slot (likely open / risky / likely full against open / full
    at the slot): **false reassurance** (full rate among `likely open`) first, then the
    open rate among `likely full` and each verdict's coverage; `usually fills by` hit
    rate;
  - calibration near the thresholds: sections predicted 0.15–0.35, 0.4–0.6 and
    0.5–0.7, each with count, mean prediction and full rate;
  - the raw, calibrated, pre-damped and final stages from the frozen diagnostics CSV, scored
    separately;
  - breakdowns by history (`instructor` / `course` / `equivalent` / `new`), seat
    change ≥ 10%, `list_changed`, `pool_step == 0` empty-step transitions, and no eligible demand ahead;
  - each archived live file (`data/forecasts/live/spring-2027/`, hash checked): AUC
    and Brier for the later slots against the frozen shipped forecast on the same sections;
  - v5 and v7 against shipped v8 on the sections they share, and on their own: the
    `WCS 210/ASC 200` sections at P1 Y1, single-year-Tier-1 `KAZ` courses (`KAZ 313`,
    `KAZ 201`, `KAZ 350`), and the sections that got history from §3.2.1's type aliases.
- Write the results and two or three sentences of interpretation to
  `evidence/scoring.md`. Note any slot where the verdict thresholds (Decision 8) should
  move, and whether calibration should be refit across terms (spec §10 item 8).
  Changing either is a new decision for the owner. Corrections for one group (a
  breakdown above) are proposed only if they hold in Spring 2027 and in the backtest.

## Done when

- Spec criterion 12; `make check-fast` green; a fixture test for the hash refusal.

## Comments

- 2026-12-10: updated stale `v6` references to shipped v8 (plus v7 comparison), added pre-registration (`late_added == 0`) primary scoring, pre-damped stage, and empty-step breakdown.
