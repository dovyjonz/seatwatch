"""Regression checks for clean v8 training and probability evaluation."""

from datetime import date

import pytest

from seatwatch.forecast.build import _facts, reference_predictions
from seatwatch.forecast.features import grade_publication, with_grades
from seatwatch.forecast.labels import SLOTS, TARGETS
from seatwatch.forecast.model import (
    HGB_SETTINGS,
    SEEDS,
    bootstrap_improvements,
    damp_empty_steps,
    fills_by_hits,
)


def test_grades_are_published_before_opening_and_masked_across_terms(tmp_path):
    pd = pytest.importorskip("pandas")
    path = tmp_path / "grades.csv"
    path.write_text(
        "term,course_code,section,faculty,avg_gpa,pct_F,pct_W_AW\n"
        "FA2025,CSCI 101,1L,Ada Lovelace,2,0,0\n"
        "SP2026,CSCI 101,1L,Ada Lovelace,4,0,0\n"
        "FA2026,CSCI 101,1L,Ada Lovelace,3,0,0\n"
    )
    frame = pd.DataFrame({"prof": ["Ada Lovelace"], "key": ["CSCI 101"]})
    assert grade_publication("FA2026") == date(2027, 2, 10)
    assert grade_publication("SP2027") == date(2027, 7, 30)
    assert with_grades(frame, "Fall 2026", path).g_course_gpa.item() == 3
    masked = with_grades(frame, "Fall 2026", path, exclude_history=("Spring 2026",))
    assert masked.g_course_gpa.item() == 2


def test_hgb_seeds_produce_distinct_predictions_with_feature_subsampling():
    np = pytest.importorskip("numpy")
    ensemble = pytest.importorskip("sklearn.ensemble")
    threadpool = pytest.importorskip("threadpoolctl")
    features = np.random.default_rng(0).normal(size=(200, 8))
    labels = features[:, 0] > 0
    assert SEEDS == tuple(range(10))
    assert HGB_SETTINGS["max_features"] == 0.4
    with threadpool.threadpool_limits(limits=1):
        predictions = [
            ensemble.HistGradientBoostingClassifier(random_state=seed, **HGB_SETTINGS)
            .fit(features, labels)
            .predict_proba(features)
            for seed in SEEDS[:2]
        ]
    assert not np.array_equal(*predictions)


def test_damping_uses_schedule_and_only_known_nonpermission_pools():
    np = pytest.importorskip("numpy")
    pd = pytest.importorskip("pandas")
    test = pd.DataFrame(
        [
            {"in_prio": 1, "permission": 0, "pool1": 10},
            {"in_prio": 1, "permission": 0, "pool1": 0},
            {"in_prio": 1, "permission": 1, "pool1": 10},
            {"in_prio": 0, "permission": np.nan, "pool1": np.nan},
            {"in_prio": 1, "permission": 0, "pool1": 10},
        ]
    ).assign(term="Fall 2026", dept="KAZ")
    test[[f"pool_step_{slot}" for slot in SLOTS]] = 0.0
    test.loc[3:, "pool_step_P1 Y3"] = np.nan
    test.loc[0, "pool_step_P2 Y4+"] = 10
    raw = np.tile([0.3, 0.35, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0], (len(test), 1))
    result = damp_empty_steps(test, raw)
    assert result[0].tolist() == pytest.approx(
        [0.05, 0.05, 0.7, 0.8, 0.812, 0.82328, 0.8338832, 0.843850208]
    )
    assert result[1].tolist() == pytest.approx(
        [0.06, 0.1164, 0.7, 0.718, 0.73492, 0.7508248, 0.765775312, 0.77982879328]
    )
    np.testing.assert_array_equal(result[2:], raw[2:])
    spring = damp_empty_steps(test.assign(term="Spring 2027"), raw)
    assert spring[0, 2] == 0.05


def test_popular_reason_needs_two_prior_sections():
    pd = pytest.importorskip("pandas")
    row = pd.Series(
        {
            "history_dept": "KAZ",
            "history_level": 3,
            "instructor": "Ada Lovelace",
            "p_R2": 1.0,
            "p_n": 1,
        }
    )
    assert [reason["code"] for reason in _facts(row)[0]] == ["new"]
    row["p_n"] = 2
    assert [reason["code"] for reason in _facts(row)[0]] == ["new", "popular"]


def test_reference_alignment_and_paired_improvements():
    np = pytest.importorskip("numpy")
    pd = pytest.importorskip("pandas")
    test = pd.DataFrame(
        {
            "key": ["CSCI 101", "CSCI 101", "KAZ 100", "KAZ 100"],
            "sec": ["1L", "2L", "1L", "2L"],
        }
    )
    test["course"] = test.key
    outcomes = np.tile([[0], [1], [0], [1]], (1, len(TARGETS)))
    test[list(TARGETS)] = outcomes
    reference = test.assign(split="test")
    reference[[f"p_{slot}" for slot in SLOTS]] = 1 - outcomes
    baseline = reference_predictions(reference.iloc[::-1], "test", test)
    np.testing.assert_array_equal(baseline, 1 - outcomes)
    np.testing.assert_array_equal(
        bootstrap_improvements(test, baseline, outcomes, draws=20), [[1, 1], [1, 1]]
    )
    assert fills_by_hits(test, outcomes, 0.5) == (2, 2, 2)
    with pytest.raises(ValueError, match="clean section population"):
        reference_predictions(reference.iloc[:-1], "test", test)
    reference.loc[0, TARGETS[0]] = 1
    with pytest.raises(ValueError, match="clean labels"):
        reference_predictions(reference, "test", test)
