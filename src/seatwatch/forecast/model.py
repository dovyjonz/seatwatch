"""Per-slot HGB, course-grouped logistic calibration and monotone forecasts."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from importlib import import_module
from typing import TYPE_CHECKING, Any

from .features import model_columns
from .labels import OPENING, SLOTS, TARGETS, slot_times

if TYPE_CHECKING:
    from collections.abc import Callable

    ndarray = Any
    DataFrame = Any

MODEL_VERSION = "v8"
SEEDS = tuple(range(10))
EMPTY_STEP_RATE = 0.06
ZERO_AHEAD_CAP = 0.05
HGB_SETTINGS = {
    "max_iter": 200,
    "learning_rate": 0.05,
    "max_leaf_nodes": 7,
    "min_samples_leaf": 30,
    "l2_regularization": 2.0,
    "early_stopping": False,
    "max_features": 0.4,
}


@dataclass
class Predictions:
    raw: ndarray
    calibrated: ndarray
    pre_damped: ndarray
    final: ndarray


def fit_predict(features: ndarray, outcomes: ndarray, test: ndarray) -> ndarray:
    np = import_module("numpy")
    classifier = import_module("sklearn.ensemble").HistGradientBoostingClassifier

    known = np.isfinite(outcomes)
    y = outcomes[known].astype(int)
    if not len(y):
        return np.full(len(test), 0.5)
    x = features[known]
    columns = (~np.isnan(x)).any(axis=0)
    if y.min() == y.max() or not columns.any():
        return np.full(len(test), y.mean())
    x, test = x[:, columns], test[:, columns]
    estimates = [
        classifier(random_state=seed, **HGB_SETTINGS)
        .fit(x, y)
        .predict_proba(test)[:, 1]
        for seed in SEEDS
    ]
    return np.mean(estimates, axis=0)


def monotone(matrix: ndarray, *, weights: ndarray | None = None) -> ndarray:
    np = import_module("numpy")
    isotonic_regression = import_module("sklearn.isotonic").isotonic_regression

    if weights is None:
        return np.asarray([isotonic_regression(row) for row in matrix])
    return np.asarray(
        [
            isotonic_regression(row, sample_weight=weight)
            for row, weight in zip(matrix, weights, strict=True)
        ]
    )


def logits(probabilities: ndarray) -> ndarray:
    np = import_module("numpy")

    values = np.clip(probabilities, 1e-6, 1 - 1e-6)
    return np.log(values / (1 - values)).reshape(-1, 1)


def fit_calibrator(predicted: ndarray, y: ndarray) -> Callable[[ndarray], ndarray]:
    np = import_module("numpy")
    logistic = import_module("sklearn.linear_model").LogisticRegression

    if y.min() == y.max() or predicted.min() == predicted.max():
        return lambda values: np.full(len(values), y.mean())

    calibration = logistic(C=np.inf).fit(logits(predicted), y.astype(int))
    return lambda values: calibration.predict_proba(logits(values))[:, 1]


def damp_empty_steps(test: DataFrame, probabilities: ndarray) -> ndarray:
    """Cap cumulative probability growth in short windows without new demand."""
    np = import_module("numpy")

    steps = test[[f"pool_step_{slot}" for slot in SLOTS]].to_numpy(float)
    eligible = (
        test.in_prio.eq(1) & test.permission.eq(0) & np.isfinite(steps).all(axis=1)
    ).to_numpy()
    (term,) = test.term.unique()
    times = slot_times(term)
    zero_ahead = eligible & test.pool1.gt(0).to_numpy()
    final = probabilities.copy()
    previous = np.zeros(len(test))
    earlier_slot = OPENING
    for index, slot in enumerate(SLOTS):
        step = steps[:, index]
        zero_ahead &= step == 0
        if times[slot] - times[earlier_slot] <= timedelta(hours=24):
            empty = eligible & (step == 0)
            increment = EMPTY_STEP_RATE * (1 - previous[empty])
            final[empty, index] = np.minimum(
                final[empty, index], previous[empty] + increment
            )
            final[zero_ahead, index] = np.minimum(
                final[zero_ahead, index], ZERO_AHEAD_CAP
            )
        # A previous long gap can have raised the curve above the zero-ahead cap.
        final[:, index] = np.maximum(final[:, index], previous)
        previous = final[:, index]
        earlier_slot = slot
    return final


def predict_all(train: DataFrame, test: DataFrame) -> Predictions:
    np = import_module("numpy")
    group_kfold = import_module("sklearn.model_selection").GroupKFold
    threadpool_limits = import_module("threadpoolctl").threadpool_limits

    available = list(train.columns.union(test.columns))
    outcomes = train[list(TARGETS)].to_numpy(float)
    if not np.isfinite(outcomes).any(axis=0).all():
        raise ValueError("Each forecast slot needs at least one training outcome")
    folds = min(5, train.key.nunique())
    splits = (
        list(group_kfold(folds).split(train, groups=train.key)) if folds >= 2 else []
    )
    raw = np.empty((len(test), len(TARGETS)))
    oof = np.empty_like(outcomes)
    with threadpool_limits(limits=1):
        for index, slot in enumerate(SLOTS):
            columns = model_columns(available, slot)
            x_train = train.reindex(columns=columns).to_numpy(float)
            x_test = test.reindex(columns=columns).to_numpy(float)
            y = outcomes[:, index]
            raw[:, index] = fit_predict(x_train, y, x_test)
            if not splits:
                oof[:, index] = np.nanmean(y)
            for fit, held_out in splits:
                oof[held_out, index] = fit_predict(
                    x_train[fit], y[fit], x_train[held_out]
                )

    # Learn and apply calibration to scores that have already been projected
    # across slots. The final projection guards against crossings introduced by
    # fitting a different logistic calibrator for each slot.
    oof, smoothed = monotone(oof), monotone(raw)
    calibrated = np.empty_like(raw)
    for index in range(len(TARGETS)):
        known = np.isfinite(outcomes[:, index])
        calibrate = fit_calibrator(oof[known, index], outcomes[known, index])
        calibrated[:, index] = calibrate(smoothed[:, index])
    # For a crossing, move the less certain probabilities further. The
    # variance floor caps the influence of predictions near zero or one.
    weights = 1 / np.maximum(0.05, calibrated * (1 - calibrated))
    pre_damped = monotone(calibrated, weights=weights)
    return Predictions(raw, calibrated, pre_damped, damp_empty_steps(test, pre_damped))


def scores(test: DataFrame, predictions: ndarray) -> tuple[ndarray, ndarray]:
    np = import_module("numpy")
    brier_score_loss = import_module("sklearn.metrics").brier_score_loss
    roc_auc_score = import_module("sklearn.metrics").roc_auc_score

    auc, brier = [], []
    for index, label in enumerate(TARGETS):
        y = test[label].dropna()
        predicted = predictions[test[label].notna().to_numpy(), index]
        auc.append(roc_auc_score(y, predicted) if y.min() < y.max() else np.nan)
        brier.append(brier_score_loss(y, predicted) if len(y) else np.nan)
    return np.array(auc), np.array(brier)


def bootstrap_improvements(
    test: DataFrame, baseline: ndarray, forecast: ndarray, *, draws: int = 2_000
) -> ndarray:
    """Return [5%, 95%] intervals for equal-slot mean Brier and AUC gains."""
    np = import_module("numpy")
    _, groups = np.unique(test.key.to_numpy(), return_inverse=True)
    course_count = int(groups.max()) + 1
    # Resampling a course weights all its sections and their slots together.
    weights = np.random.default_rng(0).multinomial(
        course_count, np.full(course_count, 1 / course_count), size=draws
    )
    brier_gains, auc_gains = [], []
    for index, label in enumerate(TARGETS):
        y = test[label].to_numpy(float)
        known = np.isfinite(y)
        y, course = y[known], groups[known]
        old, new = baseline[known, index], forecast[known, index]
        brier_diff = (old - y) ** 2 - (new - y) ** 2
        counts = np.bincount(course, minlength=course_count)
        totals = np.bincount(course, weights=brier_diff, minlength=course_count)
        sample_counts = weights @ counts
        brier_gains.append(
            np.divide(
                weights @ totals,
                sample_counts,
                out=np.full(draws, np.nan),
                where=sample_counts > 0,
            )
        )
        auc_gains.append(
            weighted_auc(y, new, course, weights)
            - weighted_auc(y, old, course, weights)
        )

    intervals = []
    for metric in (brier_gains, auc_gains):
        # Keep the same slots in each draw, even when a draw has no positives.
        means = np.mean(metric, axis=0)
        intervals.append(np.nanpercentile(means, [5, 95]))
    return np.asarray(intervals)


def weighted_auc(
    y: ndarray, predictions: ndarray, course: ndarray, weights: ndarray
) -> ndarray:
    np = import_module("numpy")
    values, ranks = np.unique(predictions, return_inverse=True)
    positive = y == 1
    results = np.full(len(weights), np.nan)
    for index, weight in enumerate(weights):
        row_weight = weight[course]
        pos = np.bincount(
            ranks[positive], weights=row_weight[positive], minlength=len(values)
        )
        neg = np.bincount(
            ranks[~positive], weights=row_weight[~positive], minlength=len(values)
        )
        pairs = pos.sum() * neg.sum()
        if pairs:
            # A positive outranks every negative with a lower score and gets
            # half credit against a negative tied at the same score.
            results[index] = pos @ (neg.cumsum() - neg / 2) / pairs
    return results


def fills_by_hits(
    test: DataFrame, predictions: ndarray, cutoff: float
) -> tuple[int, int, int]:
    """Count predicted fills, full at the predicted slot, and first full there."""
    np = import_module("numpy")
    reaches = predictions >= cutoff
    row = np.flatnonzero(reaches.any(axis=1))
    slot = reaches[row].argmax(axis=1)
    outcomes = test[list(TARGETS)].to_numpy(float)
    # A missing label at or before the predicted slot makes exact timing unknown.
    known = np.all(
        np.isfinite(outcomes[row]) | (np.arange(len(TARGETS)) > slot[:, None]), axis=1
    )
    row, slot = row[known], slot[known]
    full = outcomes[row, slot] == 1
    first = (outcomes[row] == 1).argmax(axis=1)
    return len(row), int(full.sum()), int((full & (first == slot)).sum())


def calibration_diagnostics(
    test: DataFrame, predictions: ndarray
) -> list[tuple[float, float]]:
    """Estimate held-out intercept and slope against the final probability logits."""
    np = import_module("numpy")
    logistic = import_module("sklearn.linear_model").LogisticRegression

    result = []
    for index, label in enumerate(TARGETS):
        known = test[label].notna().to_numpy()
        outcomes = test.loc[known, label].to_numpy()
        log_odds = logits(predictions[known, index])
        if np.unique(outcomes).size < 2 or np.ptp(log_odds) == 0:
            result.append((np.nan, np.nan))
            continue
        fit = logistic(C=np.inf, tol=1e-9, max_iter=1_000).fit(log_odds, outcomes)
        result.append((float(fit.intercept_[0]), float(fit.coef_[0, 0])))
    return result


def copy_history(train: DataFrame, test: DataFrame) -> ndarray:
    np = import_module("numpy")

    return np.column_stack(
        [
            test[f"s_h_{label}"]
            .fillna(test[f"o_h_{label}"])
            .fillna(train[label].mean())
            for label in TARGETS
        ]
    )
