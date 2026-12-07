"""Course index publication from deterministic SQLite observations."""

import hashlib
import json

import pytest

from seatwatch.data.database_manager import DatabaseManager
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.website.data import get_semester_data
from seatwatch.website.static_manifest import (
    _validate_course_index,
    build_frontend_payloads_v3,
    publish_semester,
)

_SEMESTER = "Spring 2027"
_CODE = "MATH 501"


def _publish_index(tmp_path, *, archived=False, finish=False):
    database = DatabaseManager(db_path=str(tmp_path / "index.db"), semester=_SEMESTER)
    observations = [
        ("07:55", 10, 4, 5, "Former Teacher", True),
        ("08:00", 12, 4, 5, "Former Teacher", True),
        ("08:40", 10, 4, 5, "A. Teacher", True),
        ("09:10", 10, 5, 5, "B. Teacher", True),
        ("09:20", 10, 5, 6, "B. Teacher", True),
        ("09:30", 10, 5, 5, "B. Teacher", False),
        ("09:40", 10, 4, 5, "B. Teacher", False),
    ]
    if finish:
        observations.append(("10:01", 10, 5, 5, "B. Teacher", False))
    for time, lecture_capacity, lab_taken, lab_capacity, name, extra in observations:
        sections = {
            "1L": Section("1L", "L", 3, lecture_capacity, 3 / lecture_capacity, name),
            "1B": Section(
                "1B", "B", lab_taken, lab_capacity, lab_taken / lab_capacity, ""
            ),
        }
        if extra:
            sections["2L"] = Section("2L", "L", 1, 10, 0.1, "")
        course = Course(_CODE, "MATH", sections, 0.0, "Math")
        database.store_enrollment_snapshot(
            EnrollmentSnapshot(f"2026-12-22 {time}:00", _SEMESTER, 0.4, {_CODE: course})
        )

    milestones = [
        {
            "time": f"2026-12-22T{time}:00+05:00",
            "kind": "slot",
            "round": "P1",
            "group": group,
            "label": group,
            "color": "#000",
        }
        for time, group in [("09:00", "Y4+"), ("10:00", "Y3")]
    ]
    data = get_semester_data(_SEMESTER, database=database, archive_window=archived)
    summary, departments = build_frontend_payloads_v3(
        data=data, milestones=milestones, semester=_SEMESTER
    )
    publication = publish_semester(
        tmp_path / "site",
        semester_slug="spring-2027",
        semester=_SEMESTER,
        current_snapshot=summary["currentSnapshot"],
        summary=summary,
        departments=departments,
        data=data,
        archived=archived,
    )
    manifest = json.loads(publication.manifest_path.read_bytes())
    reference = manifest["courseIndex"]
    blob = (publication.manifest_path.parent / reference["url"]).read_bytes()
    assert reference["bytes"] == len(blob)
    assert reference["sha256"] == hashlib.sha256(blob).hexdigest()
    assert reference["schemaVersion"] == 1
    return manifest, json.loads(blob)


def test_live_course_index_shape_and_chip_limit(tmp_path):
    manifest, index = _publish_index(tmp_path)
    assert index["schemaVersion"] == 1
    assert index["semester"] == _SEMESTER
    assert index["generatedAt"] == manifest["generatedAt"]
    sections, spark, deltas, chips, level = index["courses"][_CODE]
    assert sections == [["1B", "B", 4, 5], ["1L", "L", 3, 10]]
    assert len(spark) == 24
    assert spark[0] == spark[-1] == 80
    assert 100 in spark
    assert deltas == [2, -2, 1, -1]
    assert [(chip["kind"], chip["section"]) for chip in chips] == [
        ("removed", "2L"),
        ("profReplaced", "1L"),
        ("capReverted", "1B"),
    ]
    assert [index["timestamps"][chip["t"]] for chip in chips] == [
        "2026-12-22T09:30:00+05:00",
        "2026-12-22T09:10:00+05:00",
        "2026-12-22T09:30:00+05:00",
    ]
    assert level == 500

    chips.append(chips[-1])
    with pytest.raises(ValueError, match="at most three events"):
        _validate_course_index(index, _SEMESTER, manifest["generatedAt"])


def test_archived_course_index_samples_at_slot_ends(tmp_path):
    _, index = _publish_index(tmp_path, archived=True, finish=True)
    assert index["courses"][_CODE][1] == [80, 100]
    assert index["courses"][_CODE][3] == []
