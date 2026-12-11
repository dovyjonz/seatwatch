"""Acceptance checks on the owner's local registrar inputs and frozen v5 CSV."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING

import pytest

from seatwatch.forecast.build import (
    BACKTEST_TERMS,
    BUILD_TERM,
    CHRONOLOGICAL_SPLIT,
    DATA,
    DEFAULT_PRIORITIES,
    POINT_IN_TIME_V5,
    SPLITS,
    backtest_frames,
    database_path,
    forecast_paths,
    load_inputs,
    write_forecast,
)
from seatwatch.forecast.labels import SLOTS
from seatwatch.forecast.model import copy_history, predict_all, scores

if TYPE_CHECKING:
    from seatwatch.forecast.build import Inputs

FROZEN_SLOTS = ("R1Y3", "R1Y2", "R1Y1", "R2Y4", "R2Y3", "R2Y2", "R2Y1", "ALL")


@pytest.fixture(scope="module")
def real_inputs() -> Inputs:
    pytest.importorskip("pandas")
    pytest.importorskip("sklearn")
    terms = ["Spring 2025", *BACKTEST_TERMS, BUILD_TERM]
    if not all(database_path(term).is_file() for term in terms):
        pytest.skip("local enrollment databases are unavailable")
    if not (DATA / "estimator/grades.csv").is_file():
        pytest.skip("local grade research input is unavailable")
    return load_inputs(terms, DEFAULT_PRIORITIES, current=BUILD_TERM)


@pytest.fixture(scope="module")
def frames(real_inputs: Inputs) -> dict:
    return {term: real_inputs.frame(term) for term in (*BACKTEST_TERMS, BUILD_TERM)}


@pytest.mark.integration
def test_point_in_time_tuned_backtest(real_inputs: Inputs):
    # Round 3 remeasured the untuned v6 baseline with held-out history excluded.
    baseline_brier = {"Fall 2026": 0.130167, "Spring 2026": 0.131364}
    for training, term in SPLITS:
        train, test = backtest_frames(real_inputs, training, term)
        baseline_auc, _ = scores(test, copy_history(train, test))
        auc, brier = scores(test, predict_all(train, test).final)
        reference_auc, _ = POINT_IN_TIME_V5[term]
        assert (auc > baseline_auc).all()
        assert auc.mean() >= sum(reference_auc) / len(SLOTS) - 0.01, (term, auc)
        assert brier.mean() < baseline_brier[term], (term, brier)

    train, test = backtest_frames(real_inputs, *CHRONOLOGICAL_SPLIT)
    auc, brier = scores(test, predict_all(train, test).final)
    assert auc.mean() >= 0.838656 - 0.005
    assert brier.mean() <= 0.149588 + 0.002


@pytest.mark.integration
def test_reverse_backtest_holds_out_enrollment_history(
    real_inputs: Inputs, monkeypatch
):
    pd = pytest.importorskip("pandas")
    training, term = SPLITS[1]
    train, test = backtest_frames(real_inputs, training, term)
    masked = real_inputs.sections[term].copy()
    label = "full_P1 Y1"
    masked[label] = 1 - masked[label]
    monkeypatch.setitem(real_inputs.sections, term, masked)
    new_train, new_test = backtest_frames(real_inputs, training, term)
    pd.testing.assert_frame_equal(train, new_train)
    assert not test[label].equals(new_test[label])


@pytest.fixture(scope="module")
def real_forecast(
    real_inputs: Inputs, frames: dict, tmp_path_factory: pytest.TempPathFactory
) -> tuple[Path, Path]:
    pd = pytest.importorskip("pandas")
    term = BUILD_TERM
    frame = frames[term]
    training = pd.concat([frames[item] for item in BACKTEST_TERMS], ignore_index=True)
    forecasts = predict_all(training, frame)
    paths = forecast_paths(tmp_path_factory.mktemp("real-forecast"), term)
    write_forecast(
        term,
        frame,
        forecasts,
        real_inputs.documents[term],
        real_inputs.cells[term],
        paths,
        replace=False,
    )
    return paths


@pytest.mark.integration
def test_spring_2027_forecast_size(real_forecast: tuple[Path, Path]):
    encoded = real_forecast[0].read_bytes()
    courses = json.loads(encoded)["courses"]
    assert all("tiers" not in course for course in courses.values())
    assert all(
        value is not None and value != ""
        for course in courses.values()
        for section in course["sections"].values()
        for reason in section["reasons"]
        for value in reason.values()
    )
    size = len(encoded)
    assert size < 250_000, f"Spring 2027 JSON is {size:,} bytes (budget 250,000)"


@pytest.mark.integration
def test_spring_2027_forecast_history(frames: dict, real_forecast: tuple[Path, Path]):
    pd = pytest.importorskip("pandas")
    courses = json.loads(real_forecast[0].read_text())["courses"]
    diagnostics = pd.read_csv(real_forecast[1])
    assert set(diagnostics.loc[diagnostics.course == "WCS 210/ASC 200", "history"]) == {
        "equivalent"
    }
    assert set(diagnostics.loc[diagnostics.course == "WCS 150/ASC 100", "history"]) <= {
        "course",
        "new",
    }
    frame = frames[BUILD_TERM]
    phys_labs = frame.loc[(frame.course == "PHYS 162") & (frame.typ == "B"), "sec"]
    assert not phys_labs.empty
    assert {"WCS 210/ASC 200", "WCS 150/ASC 100", "PHYS 162"} <= courses.keys()
    assert set(
        diagnostics.loc[
            (diagnostics.course == "PHYS 162") & diagnostics.section.isin(phys_labs),
            "history",
        ]
    ) <= {"course", "instructor"}


@pytest.mark.integration
def test_spring_2027_forecast_matches_frozen_v5(real_forecast: tuple[Path, Path]):
    pd = pytest.importorskip("pandas")
    reference = Path("output/estimator/bt/forecast_spring_2027_v5.csv")
    root = Path.cwd()
    if not reference.is_file() and root.parent.parent.name == ".claude":
        reference = root.parents[2] / reference
    if not reference.is_file():
        pytest.skip("frozen Spring 2027 v5 forecast is unavailable")
    courses = json.loads(real_forecast[0].read_text())["courses"]
    probabilities = pd.DataFrame(
        [
            (course, sec, *row["p"])
            for course, entry in courses.items()
            for sec, row in entry["sections"].items()
        ],
        columns=["course", "sec", *SLOTS],
    )
    frozen = pd.read_csv(reference)
    matched = probabilities.merge(frozen, on=["course", "sec"], validate="one_to_one")
    assert len(matched) > 0
    rho = {
        slot: matched[slot].corr(matched[f"p_full_{old}"], method="spearman")
        for slot, old in zip(SLOTS, FROZEN_SLOTS, strict=True)
    }
    # Ticket 01's census aliases restore previously unmatched Political Science pools.
    floors = {"P1 Y3": 0.8}
    assert all(value >= floors.get(slot, 0.9) for slot, value in rho.items()), rho
