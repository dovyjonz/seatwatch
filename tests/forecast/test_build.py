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
        if term == "Spring 2027":
            cutoff = _snapshot(term, slots[OPENING] - timedelta(minutes=1), 0)
            cutoff.courses["MATH 100"].sections["3L"] = Section("3L", "L", 0, 50, 0)
            store.write_snapshot(cutoff)
        for index, slot in enumerate(SLOTS, start=1):
            snapshot = _snapshot(term, slots[slot], index)
            if term == "Spring 2027":
                snapshot.courses["MATH 100"].sections["3L"] = Section(
                    "3L", "L", 0, 50, 0
                )
                snapshot.courses["CSCI 101"].sections["1L"].section_type = "S"
            store.write_snapshot(snapshot)
        # A section change after the last slot establishes coverage at P3 too.
        last = _snapshot(term, slots["P3"] + timedelta(minutes=1), 0)
        if term == "Spring 2027":
            last.courses["MATH 100"].sections["3L"] = Section("3L", "L", 0, 50, 0)
            last.courses["CSCI 101"].sections["1L"].section_type = "S"
        store.write_snapshot(last)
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

    from seatwatch.forecast.build import Inputs, forecast_paths, write_forecast
    from seatwatch.forecast.equivalents import history_codes
    from seatwatch.forecast.features import (
        FILL_HISTORY,
        model_columns,
        review_candidates,
    )
    from seatwatch.forecast.model import predict_all
    from seatwatch.forecast.pools import pools
    from seatwatch.forecast.priorities import parse_rows
    from seatwatch.forecast.verdicts import VERDICT_THRESHOLDS
    from seatwatch.priorities.parse import parse_rows as parse_shared_rows
    from seatwatch.priorities.rules import combined_course_rules, tiers_digest

    pd = pytest.importorskip("pandas")
    pytest.importorskip("sklearn")
    prior, target = "Spring 2026", "Spring 2027"
    sections = {
        term: term_sections(database_path(term, two_terms), term)
        for term in (prior, target)
    }
    other = "Fall 2025"
    sections[other] = sections[prior].assign(
        term=other, late_added=sections[prior].course.eq("MATH 100")
    )
    sections[prior] = sections[prior].loc[sections[prior].course != "MATH 100"]
    pdf_rows = {
        prior: [
            [
                str(number),
                code,
                "Title",
                "",
                "",
                "",
                "",
                "",
                "3 year UG SSH",
                "",
                "",
                "",
            ]
            for number, code in enumerate(sections[prior].course.unique(), start=1)
        ],
        target: [
            [
                "1",
                "ASC 200/WCS 210",
                "Title",
                "",
                "",
                "",
                "",
                "",
                "1 year UG SSH",
                "",
                "",
                "",
            ],
            ["3", "WCS 150/ASC 100", "Title", "", "", "", "", "", "", "", "", ""],
            [
                "4",
                "ASC 100",
                "Title",
                "",
                "",
                "",
                "",
                "",
                "Instructor's permission required",
                "",
                "",
                "",
            ],
            ["5", "PHYS 162", "Title", "", "", "", "", "", "1 year UG SSH", "", "", ""],
        ],
    }
    pdf_rows[other] = pdf_rows[prior]
    documents = {term: parse_rows(rows) for term, rows in pdf_rows.items()}
    cells = pd.DataFrame(
        [{"major": "History", "school": "SSH", "year": 1, "value": 50}]
    )
    demands = {
        term: pools(term, rules, cells).set_index("key")
        for term, rules in documents.items()
    }
    grade_path = two_terms / "grades.csv"
    grade_path.write_text("term,course_code,section,faculty,avg_gpa,pct_F,pct_W_AW\n")
    inputs = Inputs(
        sections, documents, dict.fromkeys(sections, cells), demands, grade_path
    )
    frame = inputs.frame(target)
    assert sections[target].loc[sections[target].sec.eq("3L"), "late_added"].item()
    assert len(frame) == 12
    assert frame.loc[frame.course.eq("MATH 100"), "t_cap"].tolist() == [20, 20]
    assert frame.loc[frame.course.eq("MATH 100"), "t_n"].tolist() == [2, 2]
    assert frame.loc[frame.course.eq("CSCI 101"), "typ"].tolist() == ["L", "L"]
    assert frame.loc[frame.course.eq("MATH 100"), "o_tier"].tolist() == [2, 2]
    missing = frame[frame.course.eq("MATH 100")]
    assert missing.in_prio.eq(0).all()
    assert missing.filter(regex="^pool_(ahead|step)_").isna().all().all()
    columns = model_columns(list(frame.columns), "P1 Y1")
    assert {col for col in columns if col.startswith(FILL_HISTORY)} == {
        f"{prefix}P1 Y1" for prefix in FILL_HISTORY
    }
    assert not {
        "days_listed",
        "late_added",
        "p1_pool",
        "p1_pool_per_seat",
        "n_prereq",
        "max_prereq_level",
    }.intersection(columns)
    renamed = frame[frame.course == "WCS 210/ASC 200"]
    assert renamed.s_tier.tolist() == [2, 2]
    assert renamed.history_s_as.tolist() == ["WCS 150", "WCS 150"]
    assert renamed.sec_cap_ratio.tolist() == [1.5, 1.5]
    assert renamed.list_changed.tolist() == [1, 1]
    assert renamed.in_prio.eq(1).all()
    assert renamed["pool_step_P2 Y4+"].tolist() == [50, 50]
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
    assert blob["model"] == "v8"
    assert blob["thresholds"] == {
        **{
            str(round_number): list(values)
            for round_number, values in VERDICT_THRESHOLDS.items()
        },
        "fillsBy": 0.5,
    }
    assert blob["slots"] == list(SLOTS)
    assert blob["programs"] == {"SSH": ["History"]}
    course = blob["courses"]["WCS 210/ASC 200"]
    assert course["p1"] == [50, 0, 0, 0]
    assert course["p2"] == [0, 0, 0, 0]
    assert course["changed"] is True
    assert course["permission"] is False
    assert set(course) == {
        "permission",
        "p1",
        "p2",
        "changed",
        "sections",
        "tiersDigest",
    }
    shared = parse_shared_rows(pdf_rows[target]).courses
    assert course["tiersDigest"] == tiers_digest(
        combined_course_rules(shared, "ASC 200/WCS 210")
    )
    assert blob["courses"]["WCS 150/ASC 100"]["permission"] is False
    assert all(len(entry["tiersDigest"]) == 12 for entry in blob["courses"].values())
    assert "3L" not in blob["courses"]["MATH 100"]["sections"]
    for section in blob["courses"]["MATH 100"]["sections"].values():
        assert section["reasons"][0]["code"] == "history"
        assert section["reasons"][0]["term"] == other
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
    assert all(row["pre_damped"] for row in rows)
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
