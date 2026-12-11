# 09: Live re-forecast during registration

Status: ready-for-agent
Blocked by: 10 (v8 clean training/backtest), 03 (read side, blob)
Size: subtle
Touches: `src/seatwatch/forecast/` (`live.py` new; `model.py`, `build.py` for the coefficients; `read.py`), `frontend/src/model/forecast.mjs`, `src/seatwatch/main.py` (`forecast live`), `src/seatwatch/website/static_manifest.py` and `src/seatwatch/services/website_service.py` (hot: the `forecastLive` blob), `frontend/src/manifestData.mjs` (hot), `tests/fixtures/forecast/verdict_cases.json`, `tests/forecast/`, `frontend/test/forecast.test.mjs`, `docs/operations.md`
Milestone: E2b

## Work

Spec §3.6, Decisions 10, 11. Read `output/estimator/bt/estimator2.py` lines 100-130
(live features) and 241 (`LIVE`) first.

1. Live features at a slot's opening, from the last snapshot before the slot time,
   for any slot (the research only built them for P2 Y4+). Same definitions.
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
   archive copy with its sha256 (§3.6). Refuses to run before the first slot or after
   the last; prints the slot it used.
4. Read side: `read.py` and `forecast.mjs` take the live `p` when present, `Updated …`
   wording, the `live` reason. Shared vectors gain live cases.
5. Site build: publish the live file as a `forecastLive` blob referenced next to
   `forecast` (both validators; pruning keeps it).
6. `docs/operations.md`: the timer (ticket 07 installs it), and how to stop it.

## Done when

- Spec criterion 14; criterion 1's tables include the live table, pasted in Comments.
- `make check` green.

## Comments

- 2026-12-10: updated `Blocked by` from 02 to 10 so live logistic models train on clean pre-registration v8 probabilities without `late_added` leakage.
- 2026-12-10 (Claude review fix): specified out-of-fold, calibrated, smoothed, and damped frozen `p_t` for training the live logistic models (never in-sample `p_t`).
