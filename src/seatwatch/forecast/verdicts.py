"""Verdict thresholds and the backtest's verdict table."""

from __future__ import annotations

from collections.abc import Mapping
from importlib import import_module
from typing import TYPE_CHECKING, Any, NamedTuple

from .labels import SLOTS, TARGETS

if TYPE_CHECKING:
    DataFrame = Any
    ndarray = Any


class VerdictThresholds(NamedTuple):
    """`p < likely_open` is "likely open"; `p >= likely_full` is "likely full".

    `likely_full` None: the round never says "likely full" (everything at or
    above `likely_open` is "risky").
    """

    likely_open: float
    likely_full: float | None


# Registration estimator spec, Decision 8. Locked against the clean v8 backtest.
VERDICT_THRESHOLDS: Mapping[int, VerdictThresholds] = {
    1: VerdictThresholds(0.15, None),
    2: VerdictThresholds(0.20, 0.70),
    3: VerdictThresholds(0.20, 0.70),
}
# "Usually fills by" is the first slot with `p_full` at or above this.
USUALLY_FILLS_BY = 0.5

Thresholds = Mapping[int, VerdictThresholds]


def slot_round(slot: str) -> int:
    """Round of a slot name such as "P2 Y3"."""
    return int(slot[1])


class VerdictCounts(NamedTuple):
    observations: int
    sections: int
    courses: int
    full: int


def verdict_observations(test: DataFrame, predictions: ndarray) -> DataFrame:
    """Pair labelled slot observations with the two-decimal probabilities readers see."""
    np = import_module("numpy")
    pd = import_module("pandas")

    return pd.DataFrame(
        {
            "course": np.repeat(test.course.to_numpy(), len(SLOTS)),
            "section": np.repeat(test.sec.to_numpy(), len(SLOTS)),
            "slot": np.tile(SLOTS, len(test)),
            "p": [round(float(value), 2) for value in predictions.ravel()],
            "full": test[list(TARGETS)].to_numpy().ravel(),
        }
    ).dropna(subset=["p", "full"])


def verdict_groups(observations: DataFrame) -> dict[str, DataFrame]:
    round_one = observations.slot.str.startswith("P1 ")
    return {
        **{slot: observations[observations.slot == slot] for slot in SLOTS},
        "Round 1 pooled": observations[round_one],
        "Rounds 2–3 pooled": observations[~round_one],
        "All slots pooled": observations,
    }


def verdict_counts(
    observations: DataFrame, thresholds: Thresholds = VERDICT_THRESHOLDS
) -> tuple[VerdictCounts, VerdictCounts, VerdictCounts]:
    rounds = observations.slot.map(slot_round)
    a = rounds.map(lambda value: thresholds[value].likely_open)
    b = rounds.map(
        lambda value: (
            thresholds[value].likely_full
            if thresholds[value].likely_full is not None
            else float("inf")
        )
    )
    likely_open = observations.p < a
    likely_full = observations.p >= b

    def count(mask: Any) -> VerdictCounts:
        rows = observations[mask]
        return VerdictCounts(
            len(rows),
            len(rows.drop_duplicates(subset=["course", "section"])),
            int(rows.course.nunique()),
            int(rows.full.sum()),
        )

    return count(likely_open), count(~(likely_open | likely_full)), count(likely_full)


def percentage(numerator: int, denominator: int) -> str:
    return f"{numerator / denominator:.1%}" if denominator else "—"


def describe_thresholds(thresholds: Thresholds = VERDICT_THRESHOLDS) -> str:
    parts = []
    for number, (a, b) in sorted(thresholds.items()):
        full = f"B={b:g}" if b is not None else "no likely full"
        parts.append(f"round {number} A={a:g}, {full}")
    return f"Verdict thresholds: {'; '.join(parts)}; C={USUALLY_FILLS_BY:g}"


def print_verdict_table(test: DataFrame, predictions: ndarray) -> None:
    print(describe_thresholds())
    print(
        "Verdict shares [section-slot observations / distinct sections / distinct courses]"
    )
    print(
        "Slot | Likely open | Risky | Likely full | False reassurance | Likely-full precision"
    )
    groups = verdict_groups(verdict_observations(test, predictions))
    for name, rows in groups.items():
        counts = verdict_counts(rows)
        shares = [
            f"{percentage(item.observations, len(rows))} "
            f"[{item.observations}/{item.sections}/{item.courses}]"
            for item in counts
        ]
        opened, _, full = counts
        reassurance = percentage(opened.full, opened.observations)
        precision = percentage(full.full, full.observations)
        print(" | ".join([name, *shares, reassurance, precision]))
    for name, round_number in (("Round 1 pooled", 1), ("Rounds 2–3 pooled", 2)):
        rows = groups[name]
        upper = VERDICT_THRESHOLDS[round_number].likely_open
        lower = round(upper - 0.05, 2)
        band = rows[(rows.p >= lower) & (rows.p < upper)]
        full = int(band.full.sum())
        print(
            f"{name} boundary [{lower:.2f}, {upper:.2f}): {full}/{len(band)} full ({percentage(full, len(band))})"
        )
