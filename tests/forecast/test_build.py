"""Registration forecasts from two temporary v2 enrollment databases."""

from __future__ import annotations

from datetime import timedelta
from typing import TYPE_CHECKING

import pytest

from seatwatch.data.checkpointed_state import CheckpointedStateStore
from seatwatch.forecast.build import database_path
from seatwatch.forecast.labels import OPENING, SLOTS, slot_times, term_sections
from seatwatch.forecast.model import monotone
from seatwatch.models import Course, EnrollmentSnapshot, Section

if TYPE_CHECKING:
    from datetime import datetime
    from pathlib import Path


def _snapshot(term: str, timestamp: datetime, step: int) -> EnrollmentSnapshot:
    courses = {}
    codes = (
        "WCS 150" if term == "Spring 2026" else "WCS 210/ASC 200",
        "WCS 150/ASC 100",
        "PHYS 162",
        "CSCI 101",
        "CSCI 201",
        "MATH 100",
    )
    for index, code in enumerate(codes):
        cap = 15 if index == 0 and term == "Spring 2027" else 10
        typ = ("B" if term == "Spring 2026" else "PLB") if index == 2 else "L"
        sections = {}
        for number in (1, 2):
            identifier = f"{number}{typ}"
            enrollment = cap if step >= index + number else 0
            sections[identifier] = Section(
                identifier, typ, enrollment, cap, enrollment / cap, "Ada Lovelace"
            )
        courses[code] = Course(code, code.split()[0], sections)
    return EnrollmentSnapshot(timestamp.isoformat(sep=" "), term, 0.0, courses)


@pytest.fixture
def two_terms(tmp_path: Path) -> Path:
    pytest.importorskip("pandas")
    for term in ("Spring 2026", "Spring 2027"):
        store = CheckpointedStateStore(database_path(term, tmp_path))
        slots = slot_times(term)
        store.write_snapshot(_snapshot(term, slots[OPENING] - timedelta(minutes=15), 0))
        for index, slot in enumerate(SLOTS, start=1):
            store.write_snapshot(_snapshot(term, slots[slot], index))
        # A section change after the last slot establishes coverage at P3 too.
        store.write_snapshot(_snapshot(term, slots["P3"] + timedelta(minutes=1), 0))
    return tmp_path


def test_labels_use_the_last_observation_at_or_before_each_slot(two_terms: Path):
    frame = term_sections(database_path("Spring 2026", two_terms), "Spring 2026")
    assert len(frame) == 12
    for index, slot in enumerate(SLOTS, start=1):
        assert frame[f"full_{slot}"].sum() == sum(
            index >= course + section for course in range(6) for section in (1, 2)
        )
    fall_slots = slot_times("Fall 2026")
    assert fall_slots["P1 Y2"].hour == 14
    assert (fall_slots["P1 Y1"] - fall_slots[OPENING]).days == 7


def test_monotone_smoothing_pools_adjacent_violations():
    np = pytest.importorskip("numpy")
    pytest.importorskip("sklearn")
    probabilities = np.array([[0.1, 0.5, 0.3, 0.8]])
    assert monotone(probabilities).tolist() == [pytest.approx([0.1, 0.4, 0.4, 0.8])]
    weights = np.array([[1, 3, 1, 1]])
    assert monotone(probabilities, weights=weights).tolist() == [
        pytest.approx([0.1, 0.45, 0.45, 0.8])
    ]


def test_history_and_forecast_file(two_terms: Path):
    import csv
    import json

    from seatwatch.forecast.build import forecast_paths, write_forecast
    from seatwatch.forecast.equivalents import history_codes
    from seatwatch.forecast.features import features, review_candidates
    from seatwatch.forecast.model import predict_all
    from seatwatch.forecast.pools import pools
    from seatwatch.forecast.priorities import parse_rows

    pd = pytest.importorskip("pandas")
    pytest.importorskip("sklearn")
    prior, target = "Spring 2026", "Spring 2027"
    sections = {
        term: term_sections(database_path(term, two_terms), term)
        for term in (prior, target)
    }
    documents = {
        term: parse_rows(
            [
                [str(number), code, "Title", "", "", "", "", "", tier, "", "", ""]
                for number, code in enumerate(frame.course.unique(), start=1)
            ]
        )
        for term, frame, tier in (
            (prior, sections[prior], "3 year UG SSH"),
            (target, sections[target], "1 year UG SSH"),
        )
    }
    cells = pd.DataFrame(
        [{"major": "History", "school": "SSH", "year": 1, "value": 50}]
    )
    demands = {
        term: pools(term, rules, cells).set_index("key")
        for term, rules in documents.items()
    }
    frame = features(target, sections, documents, demands)
    renamed = frame[frame.course == "WCS 210/ASC 200"]
    assert renamed.s_tier.tolist() == [2, 2]
    assert renamed.history_s_as.tolist() == ["WCS 150", "WCS 150"]
    assert renamed.sec_cap_ratio.tolist() == [1.5, 1.5]
    assert renamed.list_changed.tolist() == [1, 1]
    assert not renamed.p_new_course.any()
    assert frame.loc[frame.course == "WCS 150/ASC 100", "s_tier"].eq(0).all()
    assert frame.loc[frame.course == "PHYS 162", "s_tier"].eq(2).all()
    assert history_codes("WCS 210/ASC 200", "Fall 2026", prior) == (
        ("WCS 210", "ASC 200"),
        None,
    )
    assert history_codes("WCS 210/ASC 200", target, "Fall 2026") == ((), None)
    assert history_codes("WCS 150/ASC 100", target, "Fall 2026")[0]
    assert any(
        "PHYS 162 vs Spring 2026 PHYS 162: first tier" in line
        for line in review_candidates(target, sections, documents)
    )

    predictions = predict_all(sections[prior], frame)
    paths = forecast_paths(two_terms, target)
    write_forecast(
        target, frame, predictions, documents[target], cells, paths, replace=False
    )
    blob = json.loads(paths[0].read_text())
    assert blob["schemaVersion"] == 1
    assert blob["semester"] == target
    assert blob["model"] == "v7"
    assert blob["slots"] == list(SLOTS)
    assert blob["programs"] == {"SSH": ["History"]}
    course = blob["courses"]["WCS 210/ASC 200"]
    assert course["p1"] == [50, 0, 0, 0]
    assert course["p2"] == [0, 0, 0, 0]
    assert course["changed"] is True
    assert course["permission"] is False
    assert set(course) == {"permission", "p1", "p2", "changed", "sections"}
    for section in course["sections"].values():
        assert len(section["p"]) == len(SLOTS)
        assert section["p"] == sorted(section["p"])
        assert all(
            0 <= probability <= 1 and round(probability, 2) == probability
            for probability in section["p"]
        )
        assert section["reasons"][0]["as"] == "WCS 150"
        assert section["reasons"][1] == {"code": "seats", "cap": 15, "prevCap": 10}
        assert type(section["reasons"][1]["prevCap"]) is int
    with paths[1].open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 12 * len(SLOTS)
    assert {row["history"] for row in rows if row["course"] == "WCS 210/ASC 200"} == {
        "equivalent"
    }
    old_bytes = [path.read_bytes() for path in paths]
    with pytest.raises(FileExistsError, match="--replace"):
        write_forecast(
            target, frame, predictions, documents[target], cells, paths, replace=False
        )
    assert [path.read_bytes() for path in paths] == old_bytes
    write_forecast(
        target, frame, predictions, documents[target], cells, paths, replace=True
    )
