"""Backtest verdicts use the probabilities and thresholds available to readers."""

import pytest

from seatwatch.forecast.labels import SLOTS, TARGETS
from seatwatch.forecast.verdicts import (
    VerdictCounts,
    print_verdict_table,
    verdict_counts,
    verdict_groups,
    verdict_observations,
)


def test_verdict_boundaries_and_pooled_counts(capsys):
    np = pytest.importorskip("numpy")
    pd = pytest.importorskip("pandas")
    test = pd.DataFrame(
        {"course": ["CSCI 101", "CSCI 101", "MATH 201"], "sec": ["1L", "2L", "1L"]}
    )
    test[list(TARGETS)] = np.nan
    # P1 Y3 (round 1): 0.249 shows as 0.25 and is risky; no "likely full" in
    # round 1, so 0.95 is risky too.
    test[TARGETS[0]] = [1, 0, 1]
    # P2 Y4+ (round 2): 0.194 is likely open, 0.199 shows as 0.20 and is risky,
    # 0.75 is likely full.
    test[TARGETS[3]] = [1, 1, 0]
    estimates = np.zeros((len(test), len(SLOTS)))
    estimates[:, 0] = [0.249, 0.95, 0.10]
    estimates[:, 3] = [0.75, 0.194, 0.199]

    groups = verdict_groups(verdict_observations(test, estimates))
    assert "P1 Y4+" not in groups
    assert verdict_counts(groups["Round 1 pooled"]) == (
        VerdictCounts(1, 1, 1, 1),
        VerdictCounts(2, 2, 1, 1),
        VerdictCounts(0, 0, 0, 0),
    )
    assert verdict_counts(groups["Rounds 2–3 pooled"]) == (
        VerdictCounts(1, 1, 1, 1),
        VerdictCounts(1, 1, 1, 0),
        VerdictCounts(1, 1, 1, 1),
    )

    print_verdict_table(test, estimates)
    output = capsys.readouterr().out
    assert (
        "Verdict thresholds: round 1 A=0.25, no likely full; "
        "round 2 A=0.2, B=0.75; round 3 A=0.2, B=0.75; C=0.5"
    ) in output
    assert (
        "All slots pooled | 33.3% [2/2/2] | 50.0% [3/3/2] "
        "| 16.7% [1/1/1] | 100.0% | 100.0%"
    ) in output
