"""Per-slot HGB, course-grouped logistic calibration and monotone forecasts."""

from __future__ import annotations

from dataclasses import dataclass
from importlib import import_module
from typing import TYPE_CHECKING, Any

from .features import model_columns
from .labels import TARGETS

if TYPE_CHECKING:
    from collections.abc import Callable

    ndarray = Any
    DataFrame = Any

MODEL_VERSION = "v7"
SEEDS = (0, 1, 2)
REQUISITE_COUNTS = {"n_prereq", "max_prereq_level"}
HGB_SETTINGS = {
    "max_iter": 200,
    "learning_rate": 0.05,
    "max_leaf_nodes": 7,
    "min_samples_leaf": 30,
    "l2_regularization": 2.0,
    "early_stopping": False,
}


@dataclass
class Predictions:
    raw: ndarray
    calibrated: ndarray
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


def predict_all(train: DataFrame, test: DataFrame) -> Predictions:
    np = import_module("numpy")
    group_kfold = import_module("sklearn.model_selection").GroupKFold
    threadpool_limits = import_module("threadpoolctl").threadpool_limits

    columns = [
        column
        for column in model_columns(list(train.columns.union(test.columns)))
        if column not in REQUISITE_COUNTS
    ]
    x_train = train.reindex(columns=columns).to_numpy(float)
    x_test = test.reindex(columns=columns).to_numpy(float)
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
        for index in range(len(TARGETS)):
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
    return Predictions(raw, calibrated, monotone(calibrated, weights=weights))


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
