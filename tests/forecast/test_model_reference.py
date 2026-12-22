"""Acceptance checks on the owner's local registrar inputs."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING

import pytest

from seatwatch.forecast.build import (
    BACKTEST_TERMS,
    BUILD_TERM,
    DATA,
    DEFAULT_PRIORITIES,
    SPLITS,
    backtest_frames,
    database_path,
    forecast_paths,
    load_inputs,
    write_forecast,
)
from seatwatch.forecast.model import predict_all

if TYPE_CHECKING:
    from seatwatch.forecast.build import Inputs

pytestmark = pytest.mark.research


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
def forecast_frame(real_inputs: Inputs):
    return real_inputs.frame(BUILD_TERM)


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
    real_inputs: Inputs, forecast_frame, tmp_path_factory: pytest.TempPathFactory
) -> tuple[Path, Path]:
    pd = pytest.importorskip("pandas")
    term = BUILD_TERM
    training = pd.concat(
        [real_inputs.frame(item, training=True) for item in BACKTEST_TERMS],
        ignore_index=True,
    )
    forecasts = predict_all(training, forecast_frame)
    paths = forecast_paths(tmp_path_factory.mktemp("real-forecast"), term)
    write_forecast(
        term,
        forecast_frame,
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
def test_spring_2027_forecast_history(forecast_frame, real_forecast: tuple[Path, Path]):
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
    phys_labs = forecast_frame.loc[
        (forecast_frame.course == "PHYS 162") & (forecast_frame.typ == "B"), "sec"
    ]
    assert not phys_labs.empty
    assert {"WCS 210/ASC 200", "WCS 150/ASC 100", "PHYS 162"} <= courses.keys()
    assert set(
        diagnostics.loc[
            (diagnostics.course == "PHYS 162") & diagnostics.section.isin(phys_labs),
            "history",
        ]
    ) <= {"course", "instructor"}
