"""Fit and evaluate per-slot live updates on historical SQLite observations."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from importlib import import_module
from itertools import pairwise
from typing import TYPE_CHECKING, Any, NamedTuple

from seatwatch.data.checkpointed_state import CheckpointedStateStore

from . import OPENING, SLOTS
from .features import model_columns
from .labels import slot_times
from .live import (
    FEATURE_NAMES,
    PAIRS,
    LiveFeatures,
    live_features,
    live_logit,
    live_probability,
    pre_registration,
    snapshot_index,
)
from .model import fit_predict

if TYPE_CHECKING:
    from pathlib import Path

    from .model import Predictions

    DataFrame = Any
    ndarray = Any

OFFSETS = (0, 10, 20, 30, 60)
SHIPPING_OFFSET = 30
type LiveRows = dict[tuple[str, str, str, str], LiveFeatures]
type SlotPair = tuple[str, str]
type Coefficients = dict[str, dict[str, list[float]]]


class Metrics(NamedTuple):
    auc: float
    brier: float


class PairResult(NamedTuple):
    frozen: Metrics
    live: Metrics
    sections: int

    @property
    def improves(self) -> bool:
        return self.live.auc > self.frozen.auc and self.live.brier < self.frozen.brier


def historical_live_rows(
    databases: dict[str, Path], offsets: tuple[int, ...]
) -> dict[int, LiveRows]:
    rows: dict[int, LiveRows] = {offset: {} for offset in offsets}
    for term, path in databases.items():
        slots = slot_times(term)
        store = CheckpointedStateStore(path, initialize=False, read_only=True)
        index = snapshot_index(store)
        baseline = pre_registration(store, index, slots[OPENING])
        if not baseline:
            continue
        snapshots: dict[int, dict[tuple[str, str], LiveFeatures]] = {}
        for (opened, time), (_, next_time) in pairwise(slots.items()):
            for offset in offsets:
                cutoff = time + timedelta(minutes=offset)
                if cutoff >= next_time:
                    continue
                observed = max((at for at in index if at <= cutoff), default=None)
                if observed is None or (offset == SHIPPING_OFFSET and observed < time):
                    continue
                snapshot_id = index[observed]
                if snapshot_id not in snapshots:
                    snapshots[snapshot_id] = live_features(
                        store.reconstruct_snapshot(snapshot_id), baseline
                    )
                rows[offset].update(
                    ((term, opened, course, section), facts)
                    for (course, section), facts in snapshots[snapshot_id].items()
                )
    return rows


class LiveSample(NamedTuple):
    y: ndarray
    frozen: ndarray
    features: list[LiveFeatures]
    positions: list[int]

    def design(self) -> list[tuple[float, ...]]:
        return [
            (live_logit(p), *facts.values)
            for p, facts in zip(self.frozen, self.features, strict=True)
        ]


def _sample(
    frame: DataFrame, frozen: ndarray, rows: LiveRows, pair: SlotPair
) -> LiveSample:
    opened, target = pair
    target_index = SLOTS.index(target)
    positions, live = [], []
    for index, (term, course, sec, late, y) in enumerate(
        frame[["term", "course", "sec", "late_added", f"full_{target}"]].itertuples(
            index=False, name=None
        )
    ):
        if (
            not late
            and y in (0, 1)
            and (facts := rows.get((term, opened, course, sec)))
        ):
            positions.append(index)
            live.append(facts)
    return LiveSample(
        frame[f"full_{target}"].to_numpy(float)[positions],
        frozen[positions, target_index],
        live,
        positions,
    )


def _fit(sample: LiveSample) -> list[float] | None:
    logistic = import_module("sklearn.linear_model").LogisticRegression
    threadpool_limits = import_module("threadpoolctl").threadpool_limits
    if len(set(sample.y)) < 2:
        return None
    with threadpool_limits(limits=1):
        model = logistic().fit(sample.design(), sample.y)
    return [float(model.intercept_[0]), *model.coef_[0].tolist()]


def fit_live_models(
    train: DataFrame,
    training_oof: ndarray | None,
    rows: LiveRows,
    approved: set[SlotPair],
) -> Coefficients:
    models: Coefficients = {}
    if training_oof is not None:
        for pair in PAIRS:
            if pair in approved and (
                weights := _fit(_sample(train, training_oof, rows, pair))
            ):
                models.setdefault(pair[0], {})[pair[1]] = weights
    return models


def _metrics(y: ndarray, p: ndarray) -> Metrics:
    metrics = import_module("sklearn.metrics")
    auc = metrics.roc_auc_score(y, p) if len(set(y)) == 2 else float("nan")
    return Metrics(auc, metrics.brier_score_loss(y, p))


def _predict(sample: LiveSample, weights: list[float]) -> list[float]:
    return [
        live_probability(p, facts, weights)
        for p, facts in zip(sample.frozen, sample.features, strict=True)
    ]


def evaluate_live(
    train: DataFrame, test: DataFrame, predictions: Predictions, rows: LiveRows
) -> dict[SlotPair, PairResult]:
    if predictions.training_oof is None:
        return {}
    models = fit_live_models(train, predictions.training_oof, rows, set(PAIRS))
    results = {}
    for opened, targets in models.items():
        for target, weights in targets.items():
            pair = opened, target
            sample = _sample(test, predictions.final, rows, pair)
            if len(sample.y):
                results[pair] = PairResult(
                    _metrics(sample.y, [round(p, 2) for p in sample.frozen]),
                    _metrics(sample.y, _predict(sample, weights)),
                    len(sample.y),
                )
    return results


def print_live_table(
    directions: dict[str, dict[SlotPair, PairResult]],
) -> set[SlotPair]:
    approved = set()
    print("\nLive +30 min by pair (AUC / Brier; frozen → live [sections])")
    print("| Opened | Later | " + " | ".join(directions) + " | Ship |")
    print("| --- | --- | " + " | ".join("---" for _ in directions) + " | --- |")
    for pair in PAIRS:
        results = [direction.get(pair) for direction in directions.values()]
        ships = len(results) == 2 and all(
            result and result.improves for result in results
        )
        if ships:
            approved.add(pair)
        cells = [
            f"{r.frozen.auc:.4f}/{r.frozen.brier:.4f} → {r.live.auc:.4f}/{r.live.brier:.4f} [{r.sections}]"
            if r
            else "—"
            for r in results
        ]
        print("| " + " | ".join((*pair, *cells, "yes" if ships else "no")) + " |")
    print(f"Approved live models: {len(approved)}/{len(PAIRS)}", flush=True)
    return approved


def compare_offsets(
    train: DataFrame,
    test: DataFrame,
    predictions: Predictions,
    rows: dict[int, LiveRows],
) -> None:
    """Compare timing on matching term/section/slot observations."""
    np = import_module("numpy")
    if predictions.training_oof is None:
        return
    training_keys = set.intersection(*(set(rows[offset]) for offset in OFFSETS))
    training_rows = {
        offset: {
            key: features
            for key, features in rows[offset].items()
            if key in training_keys
        }
        for offset in OFFSETS
    }
    models = {
        offset: fit_live_models(train, predictions.training_oof, data, set(PAIRS))
        for offset, data in training_rows.items()
    }
    losses: dict[str, list[Metrics]] = defaultdict(list)
    count = 0
    for opened, target in PAIRS:
        if not all(target in models[offset].get(opened, {}) for offset in OFFSETS):
            continue
        sample = _sample(test, predictions.final, training_rows[0], (opened, target))
        if len(set(sample.y)) < 2:
            continue
        count += len(sample.y)
        losses["Frozen v8"].append(
            _metrics(sample.y, [round(p, 2) for p in sample.frozen])
        )
        for offset in OFFSETS:
            offset_sample = _sample(
                test, predictions.final, training_rows[offset], (opened, target)
            )
            losses[f"+{offset} min"].append(
                _metrics(
                    sample.y, _predict(offset_sample, models[offset][opened][target])
                )
            )
    print(f"\nTiming on the same {count} section/pair observations, mean over pairs")
    print("| Input | AUC | Brier |\n| --- | --- | --- |")
    for label, values in losses.items():
        auc, brier = np.mean(values, axis=0)
        print(f"| {label} | {auc:.5f} | {brier:.5f} |")


def compare_research_hgb(
    train: DataFrame, test: DataFrame, predictions: Predictions, opening_rows: LiveRows
) -> None:
    """Research HGB and frozen-only isotonic calibration on the same clean split."""
    np = import_module("numpy")
    isotonic = import_module("sklearn.isotonic").IsotonicRegression
    group_kfold = import_module("sklearn.model_selection").GroupKFold
    threadpool_limits = import_module("threadpoolctl").threadpool_limits
    settings = {
        "max_iter": 300,
        "learning_rate": 0.03,
        "max_leaf_nodes": 7,
        "min_samples_leaf": 30,
        "l2_regularization": 2.0,
    }
    opened = "P2 Y4+"
    predictions_by_slot = []
    samples = []
    # Use the same v8 pre-registration columns as the logistic comparison.
    for target in SLOTS[SLOTS.index(opened) + 1 :]:
        pair = (opened, target)
        fit = _sample(train, np.zeros((len(train), len(SLOTS))), opening_rows, pair)
        score = _sample(test, predictions.final, opening_rows, pair)
        if len(set(fit.y)) < 2 or not len(score.y):
            continue
        fit_rows, test_rows = train.iloc[fit.positions], test.iloc[score.positions]
        columns = model_columns(list(train.columns.union(test.columns)), target)
        x = fit_rows.reindex(columns=columns).to_numpy(float)
        x_test = test_rows.reindex(columns=columns).to_numpy(float)
        x_live = np.column_stack((x, [facts.values for facts in fit.features]))
        test_live = np.column_stack(
            (x_test, [facts.values for facts in score.features])
        )
        raw = np.empty(len(x))
        groups = min(5, fit_rows.key.nunique())
        if groups < 2:
            continue
        with threadpool_limits(limits=1):
            for use, held in group_kfold(groups).split(x, groups=fit_rows.key):
                raw[held] = fit_predict(
                    x[use], fit.y[use], x[held], settings=settings, seeds=(0,)
                )
            live = fit_predict(
                x_live, fit.y, test_live, settings=settings, seeds=(0, 1, 2)
            )
        calibrated = isotonic(out_of_bounds="clip").fit(raw, fit.y).predict(live)
        predictions_by_slot.append(calibrated)
        samples.append((target, score))
    print(f"\nResearch HGB at {opened} opening ({', '.join(FEATURE_NAMES)})")
    print("| Later | Frozen v8 AUC/Brier | HGB AUC/Brier |\n| --- | --- | --- |")
    if samples and all(
        score.positions == samples[0][1].positions for _, score in samples
    ):
        from .model import monotone

        predictions_by_slot = monotone(np.column_stack(predictions_by_slot)).T
    for (target, sample), live in zip(samples, predictions_by_slot, strict=True):
        frozen = _metrics(sample.y, [round(p, 2) for p in sample.frozen])
        hgb = _metrics(sample.y, live)
        print(
            f"| {target} | {frozen.auc:.4f}/{frozen.brier:.4f} | {hgb.auc:.4f}/{hgb.brier:.4f} |"
        )
