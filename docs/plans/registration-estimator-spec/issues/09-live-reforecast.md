# 09: Live re-forecast during registration

Status: ready-for-agent
Blocked by: 10 (v8 clean training/backtest), 03 (read side, blob), [staggering](../../stagger-runtime-work.md) slice 1
Size: subtle
Touches: `src/seatwatch/forecast/` (`live.py` new; `model.py`, `build.py` for the coefficients; `read.py`), `frontend/src/model/forecast.mjs`, `src/seatwatch/main.py` (`forecast live`), `src/seatwatch/website/static_manifest.py` and `src/seatwatch/services/website_service.py` (hot: the `forecastLive` blob), `frontend/src/manifestData.mjs` (hot), `tests/fixtures/forecast/verdict_cases.json`, `tests/forecast/`, `frontend/test/forecast.test.mjs`, `src/seatwatch/website/checksums.py`, `src/seatwatch/automation/scheduler.py`, `tests/test_scheduler_*.py`, `docs/operations.md`
Milestone: E2b

## Work

Spec §3.6, Decisions 10, 11. Read `output/estimator/bt/estimator2.py` lines 100-130
(live features) and 241 (`LIVE`) first.

1. Live features 30 minutes after a slot opens, for any slot (the research only built them
   for P2 Y4+, at its opening). Same definitions. Training uses the last snapshot at or
   before +30 min, and drops a term's slot when that snapshot is from before the opening
   (Fall 2025 P2 Y3: its first one came at +31 min). See the 2026-12-11 comment.
2. In `build`: one logistic regression per (opened slot, later slot) pair on the
   **out-of-fold**, calibrated, smoothed, and damped frozen v8 `logit(p_t)` (never in-sample
   `p_t`, which would over-trust the frozen forecast) plus the live features, trained on the clean
   pre-registration (`first_seen < opening - 1 min`) training rows; write the
   coefficients into the JSON (`live`). `backtest`: the per-pair table (AUC, Brier,
   frozen vs live, both directions), the ship decision per pair, and the research's HGB
   live update at P2 Y4+ for comparison. Pairs that don't beat the frozen forecast in
   both directions are left out of `live`.
3. `seatwatch forecast live --semester …`: plain Python (no pandas or sklearn), reads
   the JSON and the semester's DB, writes `data/forecasts/<slug>.live.json` and the
   archive copy with its sha256 (§3.6). It uses the newest snapshot and the newest
   opened slot. It refuses until 30 minutes after that slot opened, and once the last slot
   has opened; prints the slot it used.
4. Read side: `read.py` and `forecast.mjs` take the live `p` when present, `Updated …`
   wording, the `live` reason. Shared vectors gain live cases.
5. Site build: publish the live file as a `forecastLive` blob referenced next to
   `forecast` (both validators; pruning keeps it). Add the live file's digest to
   `compute_semester_hash`, or a build with no new snapshot skips the new forecast.
6. Run it from the scheduler's heavy-work queue, as described in
   [the staggering spec](../../stagger-runtime-work.md) §3 (no systemd timer), and
   document it in `docs/operations.md`.

## Done when

- Spec criterion 14; criterion 1's tables include the live table, pasted in Comments.
- Scheduler tests with a fake clock: for a 09:00 slot the re-forecast starts at 09:30, not
  before, then one site build follows it; with no successful poll since 09:20 it waits for
  one, and is skipped if none comes before the next slot; it never runs for P3, a
  deadline or a term without a forecast; after a restart at 09:45 and a successful poll it doesn't run again if the live file already covers that
  slot, and does if it doesn't.
- `backtest` compares the input at the opening, +10, +20, +30 and +60 min with the real
  frozen forecast included. If +30 is not clearly better than the opening, tell the owner.
- With no new snapshot since the last build, a new live file still changes the published
  manifest.
- Its duration and peak memory on real data are recorded in Comments.
- `make check` green.

## Comments

- 2026-12-10: updated `Blocked by` from 02 to 10 so live logistic models train on clean pre-registration v8 probabilities without `late_added` leakage.
- 2026-12-10 (Claude review fix): specified out-of-fold, calibrated, smoothed, and damped frozen `p_t` for training the live logistic models (never in-sample `p_t`).
- 2026-12-11: input moved from just before the slot to 30 minutes after it opens. Measured on
  the Fall 2025, Spring 2026 and Fall 2026 databases (27 slots, copies synced from
  production 5 Dec).
  - Median share of a slot's net section enrollments, counted up to the next slot (P3: the next
    24 hours): 87% by +10 min, 92% by +20, 93% by +30, 96% by +60.
  - Predicting which sections are full at the next slot, trained on two terms and tested on
    the third (about 900 sections per slot, 24 cases):

    | Input taken | Brier | Sections wrong per slot |
    | --- | --- | --- |
    | 1 min before the slot | 0.070 | 77 |
    | +10 min | 0.028 | 28 |
    | +20 min | 0.018 | 20 |
    | +30 min | 0.017 | 17 |
    | +60 min | 0.014 | 14 |
    | +90 min | 0.012 | 12 |

  - Median share of the sections that fill by the next slot and were already full: 71% by
    +10 min, 83% by +20, 85% by +30, 90% by +60.
  - Limits: a simple stand-in model (logistic on live state plus how full the course was in
    the other terms), not the v8 forecast. Two slots had no new snapshot until +10 and +31
    min, which makes +10 look worse; without them it is 25 wrong against 16 at +30. Fall 2026
    was polled every 5–15 min around openings, which also ages its +10 data.
