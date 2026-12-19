"""Static manifest publication and rollback behavior."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from seatwatch.services.website_service import WebsiteService
from seatwatch.website import tags
from seatwatch.website.config import semester_to_slug
from seatwatch.website.static_manifest import (
    _canonical_bytes,
    _compact_timestamped_points,
    _validate_department_v3,
    build_frontend_payloads_v3,
    publish_semester,
)


def test_timestamped_compaction_preserves_terminal_duplicate_state():
    points = [
        ("2026-06-01T00:00:00+00:00", {"fill": 0.5}),
        ("2026-06-02T00:00:00+00:00", {"fill": 1.0}),
        ("2026-06-03T00:00:00+00:00", {"fill": 1.0}),
        ("2026-06-04T00:00:00+00:00", {"fill": 1.0}),
    ]

    assert _compact_timestamped_points(points) == [
        points[0],
        points[1],
        points[3],
    ]


def _publish(
    root: Path,
    *,
    enrollment: int = 10,
    hook=None,
    priorities=None,
    semester="Summer 2025",
):
    timestamp = f"2026-05-01T10:{enrollment:02}:00+00:00"
    data = {
        "sem": semester,
        "lrt": timestamp,
        "sn": [
            {"id": enrollment, "timestamp": timestamp, "overallFill": enrollment / 20}
        ],
        "cr": {
            "CSCI 101": {
                "d": "CSCI",
                "ti": "Computer Science",
                "af": enrollment / 20,
                "if": False,
                "ah": [{"i": 0, "f": enrollment / 20}],
                "ev": [],
                "s": {
                    "1L": {
                        "t": "L",
                        "in": "Instructor",
                        "ce": enrollment,
                        "cc": 20,
                        "cf": enrollment / 20,
                        "h": [
                            {
                                "i": 0,
                                "e": enrollment,
                                "c": 20,
                                "f": enrollment / 20,
                            }
                        ],
                    }
                },
            }
        },
    }
    summary, departments = build_frontend_payloads_v3(
        data=data,
        milestones=[],
        semester=semester,
    )
    return publish_semester(
        root,
        semester_slug=semester_to_slug(semester),
        semester=semester,
        generated_at=timestamp,
        current_snapshot=summary["currentSnapshot"],
        summary=summary,
        departments=departments,
        data=data,
        hook=hook,
        priorities=priorities,
    )


def _v3_data(*, csci_enrollment: int = 5) -> dict:
    timestamps = [
        "2026-06-01T00:00:00+00:00",
        "2026-06-02T00:00:00+00:00",
        "2026-06-03T00:00:00+00:00",
    ]
    return {
        "semester": "Summer 2026",
        "lastReportTime": timestamps[-1],
        "snapshots": [
            {"id": 1, "timestamp": timestamps[0], "overallFill": 0.40},
            {"id": 2, "timestamp": timestamps[1], "overallFill": 0.45},
            {"id": 3, "timestamp": timestamps[2], "overallFill": 0.50},
        ],
        "courses": {
            "CSCI 101": {
                "department": "CSCI",
                "title": "Computer Science",
                "averageFill": csci_enrollment / 10,
                "isFilled": False,
                "sections": {
                    "1L": {
                        "sectionId": 11,
                        "type": "L",
                        "instructor": "A. Instructor",
                        "currentEnrollment": csci_enrollment,
                        "currentCapacity": 10,
                        "currentFill": csci_enrollment / 10,
                        "history": [
                            {
                                "snapshotIdx": 2,
                                "fill": csci_enrollment / 10,
                                "enrollment": csci_enrollment,
                                "capacity": 10,
                            },
                            {
                                "snapshotIdx": 1,
                                "fill": 0.5,
                                "enrollment": 5,
                                "capacity": 10,
                            },
                            {
                                "snapshotIdx": 0,
                                "fill": 0.5,
                                "enrollment": 5,
                                "capacity": 10,
                            },
                        ],
                    }
                },
                "averageHistory": [
                    {"snapshotIdx": 2, "fill": csci_enrollment / 10},
                    {"snapshotIdx": 1, "fill": 0.5},
                    {"snapshotIdx": 0, "fill": 0.5},
                ],
                "events": [
                    {
                        "eventType": "capacity_changed",
                        "sectionCode": "1L",
                        "oldValue": "8",
                        "newValue": "10",
                        "snapshotTimestamp": timestamps[2],
                    }
                ],
            },
            "MATH 101": {
                "department": "MATH",
                "title": "Calculus",
                "averageFill": 0.4,
                "isFilled": False,
                "sections": {
                    "1L": {
                        "sectionId": 21,
                        "type": "L",
                        "instructor": "B. Instructor",
                        "currentEnrollment": 4,
                        "currentCapacity": 10,
                        "currentFill": 0.4,
                        "history": [
                            {
                                "snapshotIdx": 2,
                                "fill": 0.4,
                                "enrollment": 4,
                                "capacity": 10,
                            },
                            {
                                "snapshotIdx": 1,
                                "fill": 0.4,
                                "enrollment": 4,
                                "capacity": 10,
                            },
                            {
                                "snapshotIdx": 0,
                                "fill": 0.3,
                                "enrollment": 3,
                                "capacity": 10,
                            },
                        ],
                    }
                },
                "averageHistory": [
                    {"snapshotIdx": 2, "fill": 0.4},
                    {"snapshotIdx": 1, "fill": 0.4},
                    {"snapshotIdx": 0, "fill": 0.3},
                ],
                "events": [],
            },
        },
    }


def _build_v3(
    data: dict,
    *,
    milestones: list[dict[str, str | None]] | None = None,
) -> tuple[dict, dict[str, dict]]:
    if milestones is None:
        milestones = [
            {
                "time": "2026-06-03T00:00:00+00:00",
                "label": "Close",
                "color": "#78909C",
                "kind": "deadline",
                "round": None,
                "group": None,
            },
            {
                "time": "2026-06-01T00:00:00+00:00",
                "label": "Y4+",
                "color": "#FF1744",
                "priority": "1",
                "kind": "slot",
                "round": "P1",
                "group": "Y4+",
            },
        ]
    return build_frontend_payloads_v3(
        data=data,
        milestones=milestones,
        semester="Summer 2026",
    )


def _publish_v3(root: Path, data: dict, *, hook=None):
    summary, departments = _build_v3(data)
    return publish_semester(
        root,
        semester_slug="summer-2026",
        semester="Summer 2026",
        current_snapshot=summary["currentSnapshot"],
        summary=summary,
        departments=departments,
        data=data,
        hook=hook,
    )


def test_v2_published_summary_size_is_bounded(tmp_path, build_summary_fixture):
    summary = build_summary_fixture()
    publication = publish_semester(
        tmp_path / "site",
        semester_slug="spring-2027",
        semester="Spring 2027",
        current_snapshot=summary["currentSnapshot"],
        summary=summary,
        departments={},
        data={},
    )
    reference = json.loads(publication.manifest_path.read_text())["summary"]
    path = publication.manifest_path.parent / reference["url"]
    assert path.stat().st_size == reference["bytes"]
    assert reference["bytes"] <= (
        2500
        + 200 * len(summary["courses"])
        + 230 * len(summary["departments"])
        + 50 * len(summary["semesterHistory"]["runs"])
        + 200 * len(summary["recentEvents"])
        + 28 * len(summary["timestamps"])
    )
    assert json.loads(path.read_bytes())["courses"]["PHIL 101"] == [
        "PHIL",
        "Philosophy",
        [],
        0.3,
        False,
        1,
        0,
        3,
        10,
        7,
        "Seminar",
        2,
        -1,
        None,
    ]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"schemaVersion": 1}, "unsupported schemaVersion"),
        ({"totals": {}}, "summary.totals.enrolled"),
        ({"courses": {"CSCI 101": {}}}, "summary.courses.CSCI 101.department"),
        (
            {"milestones": [{"time": "2026-06-01", "label": "Y1", "color": "#fff"}]},
            "milestones.*kind",
        ),
    ],
)
def test_publication_rejects_invalid_summary_v2(tmp_path, change, message):
    summary, departments = _build_v3(_v3_data())
    with pytest.raises((TypeError, ValueError), match=message):
        publish_semester(
            tmp_path,
            semester_slug="summer-2026",
            semester="Summer 2026",
            current_snapshot=summary["currentSnapshot"],
            summary={**summary, **change},
            departments=departments,
            data={},
        )


def test_v3_builder_emits_small_summary_and_local_department_histories() -> None:
    data = _v3_data()
    sections = data["courses"]["CSCI 101"]["sections"]
    sections["2L"] = {**sections["1L"], "instructor": "A. Instructor"}
    data["courses"]["CSCI 101"]["events"].append(
        {
            "eventType": "instructor_changed",
            "sectionCode": "1L",
            "oldValue": "Former Teacher",
            "newValue": "A. Instructor",
            "snapshotIdx": 2,
        }
    )
    data["snapshots"][1]["lastSeenAt"] = "2026-06-02T06:00:00+05:00"
    summary, departments = _build_v3(data)
    assert departments["CSCI"]["previousSeenAt"] == [None, "2026-06-02T06:00:00+05:00"]
    assert summary["courses"]["CSCI 101"]["title"] == "Computer Science"
    assert summary["courses"]["CSCI 101"]["instructors"] == ["A. Instructor"]

    assert summary["schemaVersion"] == 3
    assert summary["kind"] == "semester-summary"
    assert summary["snapshotCount"] == 3
    assert summary["currentSnapshot"]["id"] == 3
    assert [
        (milestone["kind"], milestone["round"], milestone["group"])
        for milestone in summary["milestones"]
    ] == [("slot", "P1", "Y4+"), ("deadline", None, None)]
    assert all("color" not in milestone for milestone in summary["milestones"])
    assert set(summary) == {
        "schemaVersion",
        "kind",
        "semester",
        "lastReportTime",
        "snapshotCount",
        "currentSnapshot",
        "milestones",
        "courses",
        "asOf",
        "openSlotIndex",
        "termEnd",
        "sectionTypeNames",
        "totals",
        "semesterHistory",
        "slotRecap",
        "dayWindow",
        "departments",
        "timestamps",
        "previousSeenAt",
        "recentEvents",
        "seatMovements",
    }
    assert all(
        not {"history", "averageHistory", "sectionHistory", "events", "sn"}
        & set(course)
        for course in summary["courses"].values()
    )

    assert departments["CSCI"]["timestamps"] == [
        "2026-06-01T00:00:00+00:00",
        "2026-06-03T00:00:00+00:00",
    ]
    assert departments["MATH"]["timestamps"] == [
        "2026-06-01T00:00:00+00:00",
        "2026-06-02T00:00:00+00:00",
        "2026-06-03T00:00:00+00:00",
    ]
    assert all(
        point["timestampIdx"] < len(payload["timestamps"])
        for payload in departments.values()
        for course in payload["courses"].values()
        for point in course["averageHistory"]
    )
    assert all(
        point["timestampIdx"] < len(payload["timestamps"])
        for payload in departments.values()
        for course in payload["courses"].values()
        for points in course["sectionHistory"].values()
        for point in points
    )
    assert departments["CSCI"]["courses"]["CSCI 101"]["events"][0]["timestampIdx"] == 1


def test_department_v3_wire_history_round_trips_without_reindexing_raw_events(tmp_path):
    data = _v3_data()
    raw_course = data["courses"]["CSCI 101"]
    history = raw_course["sections"]["1L"]["history"]
    history[1]["fill"] = 0.1234567890123456
    data["changeEvents"] = {
        "CSCI 101": [
            {
                "eventType": "instructor_changed",
                "snapshotTimestamp": "2026-06-01T09:00:00+05:00",
                "sectionCode": "1L",
                "oldValue": "TBA",
                "newValue": "Dana Lee",
            },
            *raw_course["events"],
        ]
    }
    published = _publish_v3(tmp_path, data)
    manifest = json.loads(published.manifest_path.read_bytes())
    ref = manifest["departments"]["CSCI"]
    wire = json.loads((published.manifest_path.parent / ref["url"]).read_bytes())
    course = wire["courses"]["CSCI 101"]
    assert course["averageHistory"] == [[0, 0.5], [2, 0.5]]
    assert course["sectionHistory"]["1L"] == [
        [0, 5, 10],
        [1, 5, 10, 0.1234567890123456],
        [2, 5, 10],
    ]
    _, expanded = _build_v3(data)
    assert expanded["CSCI"]["courses"]["CSCI 101"]["sectionHistory"]["1L"] == [
        {
            "timestampIdx": time,
            "enrollment": enrolled,
            "capacity": capacity,
            "fill": explicit[0] if explicit else enrolled / capacity,
        }
        for time, enrolled, capacity, *explicit in course["sectionHistory"]["1L"]
    ]
    assert _canonical_bytes(course["events"]) == (
        b'[{"eventType":"capacity_changed","newValue":"10","oldValue":"8",'
        b'"sectionCode":"1L","timestampIdx":2}]\n'
    )
    assert wire["extraChangeTimestamps"] == ["2026-06-01T09:00:00+05:00"]
    assert [change["kind"] for change in wire["changes"]] == [
        "profAssigned",
        "capRaised",
    ]
    assert wire["changes"][0]["t"] == len(wire["timestamps"])
    with pytest.raises(ValueError, match="unsupported schemaVersion"):
        _validate_department_v3({**wire, "schemaVersion": 3}, "Summer 2026", "CSCI")
    # Capacity 0 (no seats) implies fill 0, so the row needs no explicit fill.
    course["sectionHistory"]["1L"][0] = [0, 5, 0]
    _validate_department_v3(wire, "Summer 2026", "CSCI")


@pytest.mark.parametrize(
    ("phase", "boundary"),
    [("blobs", "after"), ("manifest", "after"), ("pointer", "before")],
)
def test_v3_interrupted_publication_retries_without_immutable_conflict(
    tmp_path: Path,
    phase: str,
    boundary: str,
) -> None:
    def interrupt(current_phase: str, current_boundary: str) -> None:
        if (current_phase, current_boundary) == (phase, boundary):
            raise RuntimeError("injected publication interruption")

    with pytest.raises(RuntimeError):
        _publish_v3(tmp_path, _v3_data(), hook=interrupt)

    result = _publish_v3(tmp_path, _v3_data())
    pointer = json.loads(result.pointer_path.read_text())
    assert result.status in {"published", "unchanged"}
    assert pointer["current"] == f"manifests/{result.build_id}.json"


def test_v3_publication_keeps_unchanged_department_hashes_stable(
    tmp_path: Path,
) -> None:
    first = _publish_v3(tmp_path / "first", _v3_data(csci_enrollment=5))
    second = _publish_v3(tmp_path / "second", _v3_data(csci_enrollment=6))
    first_manifest = json.loads(first.manifest_path.read_text())
    second_manifest = json.loads(second.manifest_path.read_text())

    assert first_manifest["dataModelVersion"] == 3
    assert first_manifest["generatedAt"] == "2026-06-03T00:00:00+00:00"
    assert first_manifest["departments"]["CSCI"]["schemaVersion"] == 4
    assert first_manifest["summary"]["schemaVersion"] == 3
    assert (
        first_manifest["departments"]["CSCI"]["sha256"]
        != second_manifest["departments"]["CSCI"]["sha256"]
    )
    assert (
        first_manifest["departments"]["MATH"]["sha256"]
        == second_manifest["departments"]["MATH"]["sha256"]
    )


def test_publication_is_content_addressed_pointer_last_and_unchanged_is_noop(
    tmp_path: Path,
) -> None:
    events: list[tuple[str, str]] = []
    first = _publish(
        tmp_path, hook=lambda phase, boundary: events.append((phase, boundary))
    )
    pointer_before = first.pointer_path.read_bytes()
    files_before = sorted(
        path.relative_to(tmp_path) for path in tmp_path.rglob("*.json")
    )

    repeated = _publish(tmp_path, hook=lambda *_: pytest.fail("no write expected"))

    assert repeated.status == "unchanged"
    assert repeated.blobs_written == 0
    assert first.pointer_path.read_bytes() == pointer_before
    assert (
        sorted(path.relative_to(tmp_path) for path in tmp_path.rglob("*.json"))
        == files_before
    )
    assert events.index(("blobs", "after")) < events.index(("manifest", "after"))
    assert events.index(("manifest", "after")) < events.index(("pointer", "before"))


def test_pointer_inlines_current_manifest_and_keeps_rollback_reference(
    tmp_path: Path,
) -> None:
    first = _publish(tmp_path, enrollment=10)
    second = _publish(tmp_path, enrollment=11)
    pointer = json.loads(second.pointer_path.read_text())

    assert pointer["current"] == f"manifests/{second.build_id}.json"
    assert pointer["previous"] == f"manifests/{first.build_id}.json"
    assert pointer["currentManifest"] == json.loads(second.manifest_path.read_text())
    assert len(second.pointer_path.read_bytes()) < 10_000


@pytest.mark.parametrize("version", [1, 2])
def test_publication_replaces_old_pointer_without_a_rollback_reference(
    tmp_path, version
):
    first = _publish(tmp_path)
    pointer = json.loads(first.pointer_path.read_bytes())
    pointer["manifestVersion"] = version
    pointer["currentManifest"]["manifestVersion"] = version
    if version == 1:
        pointer["currentManifest"].pop("courseIndex")
    first.pointer_path.write_text(json.dumps(pointer))

    second = _publish(tmp_path, enrollment=11)
    pointer = json.loads(second.pointer_path.read_bytes())
    assert (
        pointer["manifestVersion"] == pointer["currentManifest"]["manifestVersion"] == 3
    )
    assert pointer["previous"] is None


def test_pruning_keeps_current_and_previous_course_indexes(tmp_path):
    blobs = []
    for enrollment in (10, 11, 12):
        result = _publish(tmp_path, enrollment=enrollment)
        manifest = json.loads(result.manifest_path.read_bytes())
        blobs.append(result.manifest_path.parent / manifest["courseIndex"]["url"])
    WebsiteService(output_dir=tmp_path)._prune_unreferenced_publication_files()
    assert [blob.is_file() for blob in blobs] == [False, True, True]


def test_legacy_pointer_without_inline_manifest_is_upgraded_in_place(
    tmp_path: Path,
) -> None:
    first = _publish(tmp_path, enrollment=10)
    second = _publish(tmp_path, enrollment=11)
    legacy = json.loads(second.pointer_path.read_text())
    del legacy["currentManifest"]
    second.pointer_path.write_text(json.dumps(legacy))

    upgraded = _publish(tmp_path, enrollment=11)
    pointer = json.loads(upgraded.pointer_path.read_text())

    assert upgraded.status == "published"
    assert upgraded.blobs_written == 0
    assert pointer["previous"] == f"manifests/{first.build_id}.json"
    assert pointer["currentManifest"] == json.loads(upgraded.manifest_path.read_text())


def test_v3_manifest_publishes_optional_priorities_without_requisites(tmp_path):
    first = _publish(tmp_path)
    first_manifest = json.loads(first.manifest_path.read_bytes())
    assert first_manifest["manifestVersion"] == 3
    assert "priorities" not in first_manifest
    assert "tags" not in first_manifest

    rule = {
        "school": "SCAI",
        "major": "Computer Science",
        "year": 3,
        "undeclared": False,
    }
    priorities = {
        "schemaVersion": 1,
        "semester": "Summer 2025",
        "fetchedAt": "2025-05-01T09:00:00+05:00",
        "programs": {"SCAI": ["Computer Science"]},
        "courses": {
            "CSCI 101": {
                "prereq": "private fixture prerequisite",
                "permission": False,
                "tiers": [[], [rule], [rule], []],
                "rawTiers": [
                    "",
                    "3 year UG SCAI Computer Science",
                    "Computer Science",
                    "",
                ],
            },
        },
    }
    second = _publish(tmp_path, priorities=priorities)
    assert second.build_id != first.build_id
    manifest = json.loads(second.manifest_path.read_bytes())
    assert manifest["manifestVersion"] == 3
    ref = manifest["priorities"]
    path = second.manifest_path.parent / ref["url"]
    assert ref["bytes"] == path.stat().st_size
    assert ref["sha256"] == path.stem
    data = json.loads(path.read_bytes())
    assert data["programs"] == priorities["programs"]
    assert data["fetchedAt"] == priorities["fetchedAt"]
    assert data["rules"] == [rule]
    assert data["courses"]["CSCI 101"] == {
        "permission": False,
        "tiers": [[], [0], [0], []],
        "rawTiers": priorities["courses"]["CSCI 101"]["rawTiers"],
    }
    assert _publish(tmp_path, priorities=priorities).status == "unchanged"

    archived = _publish(tmp_path, priorities={**priorities, "fetchedAt": None})
    archived_manifest = json.loads(archived.manifest_path.read_bytes())
    archive_data = json.loads(
        (
            archived.manifest_path.parent / archived_manifest["priorities"]["url"]
        ).read_bytes()
    )
    assert archive_data["fetchedAt"] is None
    assert archive_data["courses"] == data["courses"]
    assert "tags" not in archived_manifest

    assert _publish(tmp_path).build_id == first.build_id


def test_published_handbook_tags_follow_the_profiles_entry_year(tmp_path, monkeypatch):
    tables = tmp_path / "handbooks"
    tables.mkdir()
    monkeypatch.setattr(tags, "TABLES", tables)
    header = "handbook_year,program,school,category,tag,kind,item,source_page\n"
    (tables / "programs.toml").write_text(
        '[2026."CS"]\nschool = "SCAI"\nmajor = "Computer Science"\n'
        '[2023."CS"]\nschool = "SCAI"\nmajor = "Computer Science"\n'
    )
    (tables / "2026.csv").write_text(
        header + "2026,CS,SCAI,Electives,Tech elective,list,CSCI 101,1\n"
    )
    (tables / "2023.csv").write_text(
        header + "2023,CS,SCAI,Required,Major req,list,CSCI 101,1\n"
    )
    (tables / "shared.csv").write_text(header)
    (tables / "equivalents.csv").write_text("old_code,new_code\n")
    semester = "Spring 2027"
    published = _publish(
        tmp_path,
        semester=semester,
        priorities={
            "schemaVersion": 1,
            "semester": semester,
            "fetchedAt": "2026-12-12T09:00:00+05:00",
            "programs": {"SCAI": ["Computer Science"]},
            "courses": {},
        },
    )
    manifest = json.loads(published.manifest_path.read_bytes())
    reference = manifest["tags"]
    blob = published.manifest_path.parent / reference["url"]
    assert reference["schemaVersion"] == tags.TAGS_SCHEMA_VERSION
    assert reference["sha256"] == blob.stem
    assert reference["bytes"] == blob.stat().st_size
    payload = json.loads(blob.read_bytes())

    def tags_for(year):
        program = payload["profileMap"][year]["SCAI"]["Computer Science"]
        table = payload["programs"][year][program]
        return [table["tags"][index] for index in table["courses"]["CSCI 101"]]

    assert tags_for("2026") == [
        {"id": "Tech elective", "label": "Technical elective", "group": "elective"}
    ]
    assert tags_for("2023") == [
        {"id": "Major req", "label": "Major requirements", "group": "major"}
    ]
    assert set(payload["programs"]) == {"2026", "2023"}


def test_registrar_files_use_the_term_id_from_the_schedule_address():
    from seatwatch.website.config import get_registrar_files

    base = "https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument"
    assert get_registrar_files("Spring 2027") == {
        "sections": f"{base}&name=school_schedule_by_term&termid=826&academiclevel=1",
        "priorities": f"{base}&name=course_requirements&termid=826&academiclevel=1",
    }
    assert get_registrar_files("Fall 2026")["priorities"].endswith(
        "name=course_requirements&termid=825&academiclevel=1"
    )
