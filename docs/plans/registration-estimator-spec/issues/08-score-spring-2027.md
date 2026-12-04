# 08: Score the frozen Spring 2027 forecasts

Status: ready-for-agent
Blocked by: Spring 2027 round 3 data (from Fri 25 Dec 2026, after the owner syncs the DBs)
Size: pattern
Touches: `src/seatwatch/forecast/` (`score.py`), `src/seatwatch/main.py` (`forecast score`), `docs/plans/registration-estimator-spec/evidence/scoring.md`, `tests/forecast/`
Milestone: Score

## Work

- `seatwatch forecast score --semester "Spring 2027" FILE...`: accepts the research CSVs
  (`output/estimator/bt/forecast_spring_2027*.csv`, columns `p_full_R1Y3 …`) and the
  JSON. It checks each file's sha256 against its `.sha256` or `evidence/frozen.md`
  before scoring, and refuses on a mismatch. It computes the real labels with ticket 02's
  label code. It prints AUC and Brier per slot, the copy-history baseline, and the verdict
  confusion table (likely open / risky / likely full against open / full at the slot)
  for the JSON.
- Write the results and two or three sentences of interpretation to
  `evidence/scoring.md`. Note any slot where the verdict thresholds (Decision 8) should
  move. Changing them is a new decision for the owner.

## Done when

- Spec criterion 12; `make check-fast` green; a fixture test for the hash refusal.

## Comments
